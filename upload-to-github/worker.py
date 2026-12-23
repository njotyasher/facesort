"""Background processing: photo -> faces -> people.

Several worker threads prepare photos side by side; the face model copies
are shared through engine.ENGINE, so big servers use all their cores.
"""
from __future__ import annotations

import collections
import logging
import os
import shutil
import threading
import time

import cv2
import numpy as np
from PIL import Image, ImageOps

import db
import engine

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except Exception:  # HEIC support is optional
    pass

log = logging.getLogger("facesort")
_wake = threading.Event()
_state = {"current": None, "last_error": None}
REGROUP_EVERY = 40
WORKERS = int(os.getenv("FACESORT_WORKERS", "0")) or max(2, engine.ENGINE.copies * 2)
Image.MAX_IMAGE_PIXELS = 200_000_000   # big camera files are fine, "decompression bombs" are not


def wake() -> None:
    _wake.set()


def status() -> dict:
    return {"model_ready": engine.ENGINE.ready, "workers": WORKERS, "last_error": _state["last_error"],
            "current": _state["current"]}


# ------------------------------------------------------------------ images
def open_image(path) -> Image.Image:
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    if im.mode != "RGB":
        im = im.convert("RGB")
    return im


def _resized(im: Image.Image, max_side: int) -> Image.Image:
    c = im.copy()
    c.thumbnail((max_side, max_side), Image.LANCZOS, reducing_gap=3.0)
    return c


def open_for_processing(path) -> tuple[Image.Image, int, int]:
    """Open a (possibly huge) photo quickly: decode at reduced size when it is far
    bigger than face detection needs. Returns the image and the ORIGINAL size."""
    im = Image.open(path)
    w0, h0 = im.size
    if _rotated(im):            # the camera stored it sideways; report the upright size
        w0, h0 = h0, w0
    if im.format == "JPEG":
        im.draft("RGB", (engine.MAX_SIDE, engine.MAX_SIDE))
    im = ImageOps.exif_transpose(im)
    if im.mode != "RGB":
        im = im.convert("RGB")
    if max(im.size) > engine.MAX_SIDE:
        im.thumbnail((engine.MAX_SIDE, engine.MAX_SIDE), Image.BILINEAR, reducing_gap=2.0)
    return im, w0, h0


def _rotated(im: Image.Image) -> bool:
    try:
        return im.getexif().get(0x0112, 1) in (5, 6, 7, 8)
    except Exception:
        return False


def process_photo(row) -> None:
    adir = db.album_dir(row["album_id"])
    src = adir / "originals" / f"{row['id']}{row['ext']}"
    im, w0, h0 = open_for_processing(src)
    w, h = im.size
    view = _resized(im, 1800)
    view.save(adir / "view" / f"{row['id']}.jpg", "JPEG", quality=86, progressive=True)
    _resized(view, 520).save(adir / "thumbs" / f"{row['id']}.jpg", "JPEG", quality=80)
    del view
    bgr = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)
    del im
    faces = engine.ENGINE.analyze(bgr)
    with db.tx() as c:
        c.execute("DELETE FROM faces WHERE photo_id=?", (row["id"],))
        for f in faces:
            cur = c.execute(
                "INSERT INTO faces(album_id, photo_id, x1, y1, x2, y2, score, quality, emb) VALUES (?,?,?,?,?,?,?,?,?)",
                (row["album_id"], row["id"], f.bbox[0] / w, f.bbox[1] / h, f.bbox[2] / w, f.bbox[3] / h,
                 f.score, f.quality, f.embedding.astype(np.float32).tobytes()),
            )
            cv2.imwrite(str(adir / "faces" / f"{cur.lastrowid}.jpg"), f.crop, [cv2.IMWRITE_JPEG_QUALITY, 88])
        c.execute("UPDATE photos SET status='done', width=?, height=? WHERE id=?", (w0, h0, row["id"]))


# ---------------------------------------------------------------- grouping
_group_lock = threading.Lock()


def regroup(album_id: int, everything: bool = False) -> None:
    """Re-run grouping for one album, keeping names and every manual decision.
    everything=True (the owner's "Re-run grouping" button) also looks again at faces
    sorted in earlier uploads; people who were already sent their link never change."""
    with _group_lock:
        _regroup(album_id, everything)


def _regroup(album_id: int, everything: bool = False) -> None:
    a = db.q1("SELECT settled_face FROM albums WHERE id=?", album_id)
    settled = 0 if everything or not a else a["settled_face"]
    sent = {r["id"] for r in db.q("SELECT id FROM persons WHERE album_id=? AND sent_at IS NOT NULL", album_id)}
    rows = db.q("SELECT id, photo_id, person_id, quality, emb, locked FROM faces WHERE album_id=? AND ignored=0", album_id)
    faces, fixed, previous = [], {}, {}
    for r in rows:
        faces.append({"id": r["id"], "photo_id": r["photo_id"], "quality": r["quality"] or 0.0,
                      "emb": np.frombuffer(r["emb"], dtype=np.float32)})
        if r["person_id"] is not None:
            previous[r["id"]] = r["person_id"]
            if r["locked"] or r["id"] <= settled or r["person_id"] in sent:
                fixed[r["id"]] = r["person_id"]
    rejects = {(r["face_id"], r["person_id"]) for r in db.q(
        "SELECT r.face_id, r.person_id FROM rejects r JOIN faces f ON f.id=r.face_id WHERE f.album_id=?", album_id)}

    # "not this person" -> that face may never share a group with the person's other faces
    members: dict = {}
    for fid, pid in previous.items():
        members.setdefault(pid, set()).add(fid)
    cannot: dict = {}
    for fid, pid in rejects:
        for m in members.get(pid, ()):
            if m != fid:
                cannot.setdefault(fid, set()).add(m)
                cannot.setdefault(m, set()).add(fid)

    result = engine.group_faces(faces, fixed, rejects, cannot)

    # Map new groups to existing people (so names survive), biggest overlap first.
    named = {r["id"] for r in db.q("""SELECT id FROM persons WHERE album_id=? AND (COALESCE(name,'')<>''
                                        OR sent_at IS NOT NULL OR phone IS NOT NULL OR email IS NOT NULL)""", album_id)}
    overlap: dict = {}
    for fid, key in result.items():
        if isinstance(key, str) and fid in previous:
            k = (key, previous[fid])
            overlap[k] = overlap.get(k, 0) + 1
    taken_people = set(fixed.values())
    mapping: dict = {}
    for (key, pid), n in sorted(overlap.items(), key=lambda kv: (-(kv[0][1] in named), -kv[1])):
        if key in mapping or pid in taken_people:
            continue
        mapping[key] = pid
        taken_people.add(pid)

    with db.tx() as c:
        for key in {k for k in result.values() if isinstance(k, str)}:
            if key not in mapping:
                mapping[key] = db.new_person(c, album_id)
        # only the faces this run looked at may change; fixed ones and photos added meanwhile are left alone
        c.executemany("UPDATE faces SET person_id=NULL WHERE id=? AND locked=0",
                      [(f["id"],) for f in faces if f["id"] not in fixed])
        for fid, key in result.items():
            pid = mapping[key] if isinstance(key, str) else key
            c.execute("UPDATE faces SET person_id=? WHERE id=? AND locked=0", (pid, fid))
        # tidy: people with no faces, no name, no contact and no link sent disappear
        c.execute("""DELETE FROM persons WHERE album_id=? AND (name IS NULL OR name='')
                     AND sent_at IS NULL AND phone IS NULL AND email IS NULL
                     AND id NOT IN (SELECT DISTINCT person_id FROM faces WHERE person_id IS NOT NULL)""", (album_id,))
        c.execute("""UPDATE persons SET cover_face_id=NULL WHERE album_id=? AND cover_face_id IS NOT NULL
                     AND cover_face_id NOT IN (SELECT id FROM faces WHERE person_id=persons.id)""", (album_id,))


# ----------------------------------------------------------------- loops
_count_lock = threading.Lock()
_finished: collections.deque = collections.deque(maxlen=200)   # when recent photos finished


def seconds_per_photo() -> float | None:
    """How long one photo takes right now, all workers together (None if unknown)."""
    now = time.time()
    recent = [t for t in _finished if now - t < 600]
    if len(recent) >= 5 and recent[-1] > recent[0]:
        return (recent[-1] - recent[0]) / (len(recent) - 1)
    v = db.get_site("sec_per_photo")
    return float(v) if v else None
_since_regroup: dict[int, int] = {}     # album -> photos finished since its last regroup
_busy: dict[int, int] = {}              # album -> photos being worked on right now


def _claim():
    """Take the next queued photo so no other worker picks it."""
    with db.tx() as c:
        row = c.execute("SELECT * FROM photos WHERE status='queued' ORDER BY id LIMIT 1").fetchone()
        if row is None:
            return None
        c.execute("UPDATE photos SET status='processing' WHERE id=?", (row["id"],))
    return row


def _maybe_regroup(aid: int, final: bool) -> None:
    """Regroup now and then while photos arrive, and once more at the end.
    Big albums regroup less often (each run takes longer)."""
    with _count_lock:
        n = _since_regroup.get(aid, 0)
        if n == 0 or (final and _busy.get(aid)):
            return
        if not final:
            total = db.q1("SELECT COUNT(*) n FROM photos WHERE album_id=? AND status='done'", aid)["n"]
            if n < max(REGROUP_EVERY, total // 10):
                return
        _since_regroup[aid] = 0
    if not _group_lock.acquire(blocking=final):
        with _count_lock:                       # someone else is regrouping: try again later
            _since_regroup[aid] = _since_regroup.get(aid, 0) + n
        return
    try:
        _regroup(aid)
    except Exception:
        log.exception("regroup failed")
    finally:
        _group_lock.release()


def _worker(n: int) -> None:
    while True:
        row = _claim()
        if row is None:
            for aid in list(_since_regroup):
                _maybe_regroup(aid, final=True)
            if n == 0:
                _state["current"] = None
            _wake.wait(timeout=5)
            if n == 0:
                _wake.clear()
            continue
        aid = row["album_id"]
        _state["current"] = row["id"]
        with _count_lock:
            _busy[aid] = _busy.get(aid, 0) + 1
        try:
            process_photo(row)
        except Exception as e:
            log.exception("photo %s failed", row["id"])
            with db.tx() as c:
                c.execute("UPDATE photos SET status='error', error=? WHERE id=?", (str(e)[:300], row["id"]))
        finally:
            with _count_lock:
                _busy[aid] -= 1
                _since_regroup[aid] = _since_regroup.get(aid, 0) + 1
                _finished.append(time.time())
                if len(_finished) % 25 == 0:
                    sp = seconds_per_photo()
                    if sp:
                        try:
                            db.set_site("sec_per_photo", round(sp, 3))
                        except Exception:
                            pass
        _maybe_regroup(aid, final=False)


def _loop() -> None:
    try:
        engine.ENGINE.load()
    except Exception as e:  # model download failed etc.
        _state["last_error"] = f"Model could not load: {e}"
        log.exception("model load failed")
    log.info("face sorting: %d workers, %d model copies", WORKERS, engine.ENGINE.copies)
    for n in range(1, WORKERS):
        threading.Thread(target=_worker, args=(n,), name=f"facesort-worker-{n}", daemon=True).start()
    _worker(0)


def delete_album(album_id: int) -> None:
    with db.tx() as c:
        c.execute("DELETE FROM albums WHERE id=?", (album_id,))
    shutil.rmtree(db.DATA_DIR / "albums" / str(album_id), ignore_errors=True)


def _cleanup_loop() -> None:
    while True:
        try:
            for r in db.q("SELECT id FROM albums WHERE expires IS NOT NULL AND expires < ?", time.time()):
                log.info("album %s expired - deleting photos and face data", r["id"])
                delete_album(r["id"])
        except Exception:
            log.exception("cleanup failed")
        time.sleep(3600)


def start() -> None:
    threading.Thread(target=_loop, name="facesort-worker", daemon=True).start()
    threading.Thread(target=_cleanup_loop, name="facesort-cleanup", daemon=True).start()
