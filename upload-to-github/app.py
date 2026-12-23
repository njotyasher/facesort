"""FaceSort web server.

Run:  python -m uvicorn app:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import base64
import errno
import hashlib
import hmac
import io
import ipaddress
import json
import logging
import os
import re
import secrets
import shutil
import smtplib
import sqlite3
import threading
import time
import zipfile
from email.message import EmailMessage
from email.utils import formataddr
from pathlib import Path

import cv2
import numpy as np
from fastapi.concurrency import run_in_threadpool
from fastapi import Body, Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

import db
import engine
import worker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("facesort")

BASE = Path(__file__).parent
STATIC = BASE / "static"
ALLOWED_EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".bmp", ".tif", ".tiff"}
MAX_FILE_MB = int(os.getenv("FACESORT_MAX_FILE_MB", "100"))
DEFAULT_DAYS = int(os.getenv("FACESORT_RETENTION_DAYS", "30"))
SESSION_HOURS = int(os.getenv("FACESORT_SESSION_HOURS", "72"))
FORCE_SECURE = os.getenv("FACESORT_SECURE_COOKIES", "") == "1"   # set to 1 on an HTTPS server
PUBLIC_URL = os.getenv("FACESORT_PUBLIC_URL", "").rstrip("/")
MAX_REQUEST_MB = int(os.getenv("FACESORT_MAX_REQUEST_MB", "400"))


# ------------------------------------------------------------ secrets setup
def _persisted(name: str, env: str, make) -> str:
    v = os.getenv(env)
    if v:
        return v
    p = db.DATA_DIR / name
    if p.exists():
        return p.read_text().strip()
    v = make()
    p.write_text(v)
    return v


SECRET = _persisted("secret.key", "FACESORT_SECRET", lambda: secrets.token_hex(32)).encode()
_OWNER_FROM_ENV = bool(os.getenv("FACESORT_OWNER_PASSCODE"))
ADMIN_CODE = _persisted("owner_passcode.txt", "FACESORT_OWNER_PASSCODE",
                        lambda: "-".join(secrets.token_hex(2) for _ in range(3)))
for _f in ("secret.key", "owner_passcode.txt"):
    try:
        os.chmod(db.DATA_DIR / _f, 0o600)    # only the server account may read secrets
    except OSError:
        pass

# no automatic API docs: nothing about the API is advertised to visitors
app = FastAPI(title="FaceSort", docs_url=None, redoc_url=None, openapi_url=None)


@app.on_event("startup")
def _startup() -> None:
    db.init()
    worker.start()
    log.info("=" * 60)
    if _OWNER_FROM_ENV:
        log.info("FaceSort is running. Owner passcode: the one set in FACESORT_OWNER_PASSCODE.")
        if len(_normalise_code(ADMIN_CODE)) < 10:
            log.warning("Your owner passcode is short. Use at least 10 characters on a public server.")
    else:
        log.info("FaceSort is running.  OWNER passcode: %s", ADMIN_CODE)
        log.info("(change it with the FACESORT_OWNER_PASSCODE environment variable)")
    log.info("=" * 60)


# ------------------------------------------------------------------- auth
def _sign(payload: dict) -> str:
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode()
    sig = hmac.new(SECRET, raw.encode(), hashlib.sha256).hexdigest()[:32]
    return f"{raw}.{sig}"


def _unsign(tok: str | None) -> dict | None:
    if not tok or "." not in tok:
        return None
    raw, sig = tok.rsplit(".", 1)
    if not hmac.compare_digest(sig, hmac.new(SECRET, raw.encode(), hashlib.sha256).hexdigest()[:32]):
        return None
    try:
        p = json.loads(base64.urlsafe_b64decode(raw.encode()))
    except Exception:
        return None
    if p.get("exp", 0) < time.time():
        return None
    return p


def _pv(code: str) -> str:
    """Short fingerprint of a passcode. Stored in the sign-in cookie, so when the
    passcode changes, everyone who signed in with the old one is signed out."""
    return hmac.new(SECRET, ("pv:" + _normalise_code(code)).encode(), hashlib.sha256).hexdigest()[:12]


class Session:
    def __init__(self, p: dict | None):
        self.role = p.get("role") if p else None        # "owner" | "guest"
        self.album = p.get("album") if p else None
        if self.role == "owner" and p.get("pv") != _pv(ADMIN_CODE):
            self.role = None
        elif self.role == "guest":   # a helper, signed in with the album's helper passcode
            a = db.q1("SELECT passcode, helpers_on FROM albums WHERE id=?", self.album)
            if not a or not a["helpers_on"] or p.get("pv") != _pv(a["passcode"]):
                self.role, self.album = None, None

    def can_see(self, album_id: int) -> bool:
        return self.role == "owner" or (self.role == "guest" and self.album == album_id)

    def can_edit(self, album_id: int) -> bool:
        if self.role == "owner":
            return True
        if self.role == "guest" and self.album == album_id:
            r = db.q1("SELECT guests_can_edit FROM albums WHERE id=?", album_id)
            return bool(r and r["guests_can_edit"])
        return False


def session(request: Request) -> Session:
    return Session(_unsign(request.cookies.get("fs_session")))


def _unlocked_tokens(request: Request) -> list[str]:
    p = _unsign(request.cookies.get("fs_share"))
    return list(p.get("t", [])) if p else []


def _pinv(pin: str | None) -> str:
    return hmac.new(SECRET, ("pin:" + (pin or "")).encode(), hashlib.sha256).hexdigest()[:10]


def _share_unlocked(request: Request, token: str | None) -> bool:
    """A person's private link only works after their CURRENT password was typed on
    this device. Changing the password locks every device out again."""
    if not token:
        return False
    p = db.q1("SELECT share_pin FROM persons WHERE share_token=?", token)
    return bool(p) and f"{token}.{_pinv(p['share_pin'])}" in _unlocked_tokens(request)


def need_album(s: Session, album_id: int, edit: bool = False):
    a = db.q1("SELECT * FROM albums WHERE id=?", album_id)
    if a is None or not s.can_see(album_id):
        raise HTTPException(404, "Album not found")
    if edit and not s.can_edit(album_id):
        raise HTTPException(403, "Your passcode lets you view only")
    return a


def need_owner(s: Session) -> None:
    if s.role != "owner":
        raise HTTPException(403, "Owner passcode required")


_attempts: dict[str, list[float]] = {}
_link_fails: dict[str, list[float]] = {}


def _rate_limit(ip: str) -> None:
    """At most 10 passcode/password tries per 10 minutes from one connection."""
    now = time.time()
    if len(_attempts) > 5000:                      # forget old entries so memory stays small
        for k in [k for k, v in _attempts.items() if not v or now - v[-1] > 600]:
            _attempts.pop(k, None)
    hist = [t for t in _attempts.get(ip, []) if now - t < 600]
    if len(hist) >= 10:
        raise HTTPException(429, "Too many attempts. Please wait a few minutes and try again.")
    hist.append(now)
    _attempts[ip] = hist


def _link_locked(token: str) -> bool:
    """A private link locks for 30 minutes after 10 wrong passwords, from any
    number of devices, so its 6-digit password can't be guessed."""
    now = time.time()
    hist = [t for t in _link_fails.get(token, []) if now - t < 1800]
    _link_fails[token] = hist
    if not hist:
        _link_fails.pop(token, None)
    return len(hist) >= 10


def _is_proxy(host: str | None) -> bool:
    try:
        ip = ipaddress.ip_address(host or "")
    except ValueError:
        return False
    return ip.is_loopback or ip.is_private


def _client_ip(request: Request) -> str:
    """The visitor's address. Forwarding headers are only believed when the request
    came through our own proxy (Caddy or the Cloudflare connector on this machine),
    so nobody can fake an address to dodge the attempt limits."""
    peer = request.client.host if request.client else ""
    if _is_proxy(peer):
        fwd = (request.headers.get("cf-connecting-ip")
               or request.headers.get("x-forwarded-for", "").split(",")[-1].strip())
        if fwd:
            return fwd
    return peer or "?"


def _https(request: Request) -> bool:
    if FORCE_SECURE:
        return True
    proto = request.headers.get("x-forwarded-proto") if _is_proxy(request.client.host if request.client else "") else None
    return (proto or request.url.scheme) == "https"


def _normalise_code(code: str) -> str:
    return re.sub(r"[\s-]+", "", code or "").lower()


@app.post("/api/login")
def login(request: Request, response: Response, body: dict = Body(...)):
    _rate_limit(_client_ip(request))
    code = _normalise_code(body.get("code", ""))
    if not code:
        raise HTTPException(400, "Enter your passcode")
    payload = None
    if hmac.compare_digest(code, _normalise_code(ADMIN_CODE)):
        payload = {"role": "owner", "pv": _pv(ADMIN_CODE)}
    else:
        for a in db.q("SELECT id, passcode FROM albums WHERE helpers_on=1"):
            if hmac.compare_digest(code, _normalise_code(a["passcode"])):
                payload = {"role": "guest", "album": a["id"], "pv": _pv(a["passcode"])}
                break
    if payload is None:
        raise HTTPException(401, "That passcode doesn't match. Got a personal link? Open the link and type its password.")
    _attempts.pop(_client_ip(request), None)
    payload["exp"] = time.time() + SESSION_HOURS * 3600
    response.set_cookie("fs_session", _sign(payload), max_age=SESSION_HOURS * 3600,
                        httponly=True, samesite="lax", secure=_https(request))
    return {"role": payload["role"], "album": payload.get("album")}


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie("fs_session")
    return {"ok": True}


@app.get("/api/me")
def me(s: Session = Depends(session)):
    out = {"role": s.role, "album": s.album, "can_edit": False}
    if s.role == "guest":
        out["can_edit"] = s.can_edit(s.album)
    if s.role == "owner":
        out["can_edit"] = True
    return out


# ----------------------------------------------------------------- albums
_CODE_ABC = "abcdefghjkmnpqrstuvwxyz23456789"   # no 0/o, 1/l/i look-alikes


def _gen_code() -> str:
    """Album passcode: 8 letters and digits (about a trillion combinations)."""
    while True:
        c = "".join(secrets.choice(_CODE_ABC) for _ in range(8))
        if not db.q1("SELECT 1 FROM albums WHERE passcode=?", c) and c != _normalise_code(ADMIN_CODE):
            return c


def _album_out(a) -> dict:
    aid = a["id"]
    st = {r["status"]: r["n"] for r in db.q("SELECT status, COUNT(*) n FROM photos WHERE album_id=? GROUP BY status", aid)}
    faces = db.q1("SELECT COUNT(*) n FROM faces WHERE album_id=? AND ignored=0", aid)["n"]
    people = db.q1("SELECT COUNT(DISTINCT person_id) n FROM faces WHERE album_id=? AND person_id IS NOT NULL AND ignored=0", aid)["n"]
    unnamed = db.q1("""SELECT COUNT(DISTINCT f.person_id) n FROM faces f JOIN persons p ON p.id=f.person_id
                       WHERE f.album_id=? AND f.ignored=0 AND (p.name IS NULL OR p.name='')""", aid)["n"]
    cover = db.q1("SELECT id FROM photos WHERE album_id=? AND status='done' ORDER BY id LIMIT 1", aid)
    return {
        "id": aid, "name": a["name"], "passcode": a["passcode"], "guests_can_edit": bool(a["guests_can_edit"]),
        "helpers_on": bool(a["helpers_on"]),
        "message": a["message"] or "", "subject": a["subject"] or "",
        "created": a["created"], "expires": a["expires"],
        "photos": sum(st.values()), "done": st.get("done", 0),
        "queued": st.get("queued", 0) + st.get("processing", 0),
        "errors": st.get("error", 0), "faces": faces, "people": people, "unnamed": unnamed,
        "cover_photo": cover["id"] if cover else None,
    }


@app.get("/api/albums")
def list_albums(s: Session = Depends(session)):
    if s.role == "guest":
        a = db.q1("SELECT * FROM albums WHERE id=?", s.album)
        return [_album_out(a)] if a else []
    need_owner(s)
    return [_album_out(a) for a in db.q("SELECT * FROM albums ORDER BY created DESC")]


@app.post("/api/albums")
def create_album(body: dict = Body(...), s: Session = Depends(session)):
    need_owner(s)
    name = (body.get("name") or "").strip()[:80] or "New album"
    code = _normalise_code(body.get("passcode") or "") or _gen_code()
    if len(code) < 6:
        raise HTTPException(400, "Passcodes need at least 6 characters")
    if db.q1("SELECT 1 FROM albums WHERE passcode=?", code) or code == _normalise_code(ADMIN_CODE):
        raise HTTPException(400, "That passcode is already used. Choose another one.")
    days = int(body.get("days") or DEFAULT_DAYS)
    with db.tx() as c:
        cur = c.execute("INSERT INTO albums(name, passcode, guests_can_edit, helpers_on, created, expires) VALUES (?,?,?,?,?,?)",
                        (name, code, int(bool(body.get("guests_can_edit", True))), int(bool(body.get("helpers_on"))),
                         time.time(), time.time() + days * 86400 if days > 0 else None))
    return _album_out(db.q1("SELECT * FROM albums WHERE id=?", cur.lastrowid))


@app.get("/api/albums/{aid}")
def get_album(aid: int, s: Session = Depends(session)):
    a = need_album(s, aid)
    out = _album_out(a)
    if s.role != "owner":
        out.pop("passcode")
    out["can_edit"] = s.can_edit(aid)
    out["processing"] = worker.status()
    sp = worker.seconds_per_photo()
    out["sec_per_photo"] = round(sp, 2) if sp else None
    out["eta_seconds"] = round(sp * out["queued"]) if sp and out["queued"] else None
    return out


@app.patch("/api/albums/{aid}")
def update_album(aid: int, body: dict = Body(...), s: Session = Depends(session)):
    need_owner(s)
    need_album(s, aid)
    with db.tx() as c:
        if "name" in body:
            c.execute("UPDATE albums SET name=? WHERE id=?", ((body["name"] or "Album").strip()[:80], aid))
        if "passcode" in body:
            code = _normalise_code(body["passcode"]) or _gen_code()
            if len(code) < 6:
                raise HTTPException(400, "Passcodes need at least 6 characters")
            if db.q1("SELECT 1 FROM albums WHERE passcode=? AND id<>?", code, aid) or code == _normalise_code(ADMIN_CODE):
                raise HTTPException(400, "That passcode is already used")
            c.execute("UPDATE albums SET passcode=? WHERE id=?", (code, aid))
        if "guests_can_edit" in body:
            c.execute("UPDATE albums SET guests_can_edit=? WHERE id=?", (int(bool(body["guests_can_edit"])), aid))
        if "helpers_on" in body:
            c.execute("UPDATE albums SET helpers_on=? WHERE id=?", (int(bool(body["helpers_on"])), aid))
        if "message" in body:
            c.execute("UPDATE albums SET message=? WHERE id=?", ((str(body["message"] or "").strip()[:500]) or None, aid))
        if "subject" in body:
            c.execute("UPDATE albums SET subject=? WHERE id=?", ((str(body["subject"] or "").replace("\n", " ").strip()[:120]) or None, aid))
        if "days" in body:
            d = int(body["days"] or 0)
            c.execute("UPDATE albums SET expires=? WHERE id=?", (time.time() + d * 86400 if d > 0 else None, aid))
    return _album_out(db.q1("SELECT * FROM albums WHERE id=?", aid))


@app.delete("/api/albums/{aid}")
def delete_album(aid: int, s: Session = Depends(session)):
    need_owner(s)
    need_album(s, aid)
    worker.delete_album(aid)
    return {"ok": True}


# ----------------------------------------------------------------- upload
KEEP_FREE = int(float(os.getenv("FACESORT_KEEP_FREE_GB", "2")) * 1024 ** 3)   # never fill the disk completely


def _room() -> int:
    """Bytes that can still be stored before the server's disk counts as full."""
    return max(0, shutil.disk_usage(db.DATA_DIR).free - KEEP_FREE)


def _store_photo(aid: int, adir: Path, name: str, ext: str, data: bytes) -> str:
    """Save one photo: returns "" when added, "dupe" when already here, or why it was refused."""
    sha = hashlib.sha1(data).hexdigest()
    if db.q1("SELECT 1 FROM photos WHERE album_id=? AND sha1=?", aid, sha):
        return "dupe"
    try:
        from PIL import Image
        Image.open(io.BytesIO(data)).verify()
    except Exception:
        return "File is damaged or not an image"
    # write to a temporary name first, so a half-written photo can never appear in the album
    tmp = adir / "originals" / f".{sha}.{secrets.token_hex(4)}.part"
    try:
        tmp.write_bytes(data)
        with db.tx() as c:
            cur = c.execute("INSERT INTO photos(album_id, filename, ext, sha1, size, created) VALUES (?,?,?,?,?,?)",
                            (aid, name, ext, sha, len(data), time.time()))
            os.replace(tmp, adir / "originals" / f"{cur.lastrowid}{ext}")
    except sqlite3.IntegrityError:      # the same photo arrived twice at the same moment
        return "dupe"
    except OSError as e:
        log.error("could not store a photo: %s", e)
        raise HTTPException(507 if e.errno == errno.ENOSPC else 500,
                            "The server's disk is full" if e.errno == errno.ENOSPC else "The server could not save the photo")
    finally:
        tmp.unlink(missing_ok=True)
    return ""


@app.post("/api/albums/{aid}/photos")
async def upload(aid: int, files: list[UploadFile] = File(...), s: Session = Depends(session)):
    need_album(s, aid, edit=True)
    adir = db.album_dir(aid)
    await run_in_threadpool(db.settle_if_new_session, aid)
    added, dupes, rejected = 0, 0, []
    for f in files:
        name = Path(f.filename or "photo.jpg").name[:150]
        ext = Path(name).suffix.lower()
        if ext not in ALLOWED_EXT:
            rejected.append({"file": name, "reason": "Not a photo format we can read"})
            continue
        if (f.size or 0) > MAX_FILE_MB * 1024 * 1024:
            rejected.append({"file": name, "reason": f"Larger than {MAX_FILE_MB} MB"})
            continue
        if _room() < (f.size or 0):
            raise HTTPException(507, "The server's disk is full")
        data = await f.read()
        # off the main loop, so the site stays quick for everyone during big uploads
        res = await run_in_threadpool(_store_photo, aid, adir, name, ext, data)
        del data
        if res == "dupe":
            dupes += 1
        elif res:
            rejected.append({"file": name, "reason": res})
        else:
            added += 1
    worker.wake()
    return {"added": added, "duplicates": dupes, "rejected": rejected}


@app.post("/api/albums/{aid}/have")
def already_uploaded(aid: int, body: dict = Body(...), s: Session = Depends(session)):
    """Which of these files (name + size) are already in the album? Lets a big
    upload carry on where it stopped instead of sending everything again."""
    need_album(s, aid, edit=True)
    items = body.get("files") or []
    if not isinstance(items, list) or len(items) > 20000:
        raise HTTPException(400, "Too many files in one check")
    have = {(r["filename"], r["size"]) for r in db.q("SELECT filename, size FROM photos WHERE album_id=?", aid)}
    out = []
    for i, it in enumerate(items):
        try:
            key = (Path(str(it.get("name", ""))).name[:150], int(it.get("size", -1)))
        except (AttributeError, TypeError, ValueError):
            continue
        if key in have:
            out.append(i)
    return {"have": out, "room": _room(), "max_file": MAX_FILE_MB * 1024 * 1024}


# ----------------------------------------------------------------- people
def _labels(aid: int) -> dict[int, str]:
    return {r["id"]: r["name"] or f"Guest {r['num'] or r['id']}"
            for r in db.q("SELECT id, name, num FROM persons WHERE album_id=?", aid)}


def _person_stats(aid: int):
    rows = db.q("""SELECT person_id, COUNT(*) faces, COUNT(DISTINCT photo_id) photos, MAX(locked) locked
                   FROM faces WHERE album_id=? AND person_id IS NOT NULL AND ignored=0 GROUP BY person_id""", aid)
    return {r["person_id"]: dict(r) for r in rows}


def _cover(pid: int, chosen: int | None) -> int | None:
    if chosen:
        return chosen
    r = db.q1("SELECT id FROM faces WHERE person_id=? AND ignored=0 ORDER BY locked DESC, quality DESC LIMIT 1", pid)
    return r["id"] if r else None


@app.get("/api/albums/{aid}/people")
def people(aid: int, s: Session = Depends(session)):
    need_album(s, aid)
    labels = _labels(aid)
    stats = _person_stats(aid)
    persons = []
    for r in db.q("SELECT * FROM persons WHERE album_id=?", aid):
        st = stats.get(r["id"])
        if not st:
            continue
        persons.append({"id": r["id"], "name": labels[r["id"]], "named": bool(r["name"]), "num": r["num"] or r["id"],
                        "photos": st["photos"], "faces": st["faces"], "cover": _cover(r["id"], r["cover_face_id"])})
    persons.sort(key=lambda p: (not p["named"], -p["photos"], p["id"]))
    unclear = db.q1("SELECT COUNT(*) n FROM faces WHERE album_id=? AND person_id IS NULL AND ignored=0", aid)["n"]

    # merge suggestions
    sugg = []
    if s.can_edit(aid) and len(persons) > 1:
        cents, photos = {}, {}
        for r in db.q("SELECT person_id, photo_id, emb, quality FROM faces WHERE album_id=? AND person_id IS NOT NULL AND ignored=0", aid):
            e = np.frombuffer(r["emb"], dtype=np.float32) * (0.5 + (r["quality"] or 0))
            cents[r["person_id"]] = cents.get(r["person_id"], 0) + e
            photos.setdefault(r["person_id"], set()).add(r["photo_id"])
        dismissed = {(r["a"], r["b"]) for r in db.q("SELECT a, b FROM dismissed")}
        covers = {p["id"]: p["cover"] for p in persons}
        for sim, a, b in engine.suggestions(cents, photos, dismissed)[:6]:
            sugg.append({"a": a, "b": b, "a_name": labels[a], "b_name": labels[b],
                         "a_cover": covers.get(a), "b_cover": covers.get(b), "similarity": round(sim, 3)})
    return {"people": persons, "unclear": unclear, "suggestions": sugg}


@app.get("/api/persons/{pid}")
def person(pid: int, s: Session = Depends(session)):
    p = db.q1("SELECT * FROM persons WHERE id=?", pid)
    if not p:
        raise HTTPException(404, "Person not found")
    need_album(s, p["album_id"])
    return _person_detail(p, include_token=s.can_edit(p["album_id"]), contacts=s.role == "owner")


def _person_detail(p, include_token=False, contacts=False) -> dict:
    faces = db.q("""SELECT f.id, f.photo_id, f.quality, f.locked FROM faces f
                    WHERE f.person_id=? AND f.ignored=0 ORDER BY f.locked DESC, f.quality DESC""", p["id"])
    photos = db.q("""SELECT DISTINCT ph.id, ph.filename, ph.width, ph.height, ph.size FROM photos ph JOIN faces f ON f.photo_id=ph.id
                     WHERE f.person_id=? AND f.ignored=0 ORDER BY ph.id""", p["id"])
    out = {
        "id": p["id"], "album_id": p["album_id"], "name": _labels(p["album_id"]).get(p["id"]),
        "named": bool(p["name"]), "cover": _cover(p["id"], p["cover_face_id"]),
        "faces": [dict(f) for f in faces],
        "photos": [dict(r) for r in photos],
    }
    if include_token:
        out["share_token"] = p["share_token"]
        out["share_pin"] = p["share_pin"]
    if contacts:                       # only the owner sees how to reach people
        out["phone"] = p["phone"]
        out["email"] = p["email"]
        out["sent_at"] = p["sent_at"]
    return out


EMAIL_RE = re.compile(r"^[^@\s<>,;\"']+@[^@\s<>,;\"']+\.[a-zA-Z]{2,}$")


def _clean_email(v) -> str | None:
    v = str(v or "").strip()
    if not v:
        return None
    if len(v) > 254 or not EMAIL_RE.match(v):
        raise HTTPException(400, "That email address doesn't look right")
    return v


def _clean_phone(v) -> str | None:
    """Store phones as +<country><number>. A number without a country code gets
    the one set on the start-page settings (for example 237 for Cameroon)."""
    raw = str(v or "").strip()
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("+"):
        pass
    elif raw.startswith("00"):
        digits = digits[2:]
    else:
        cc = re.sub(r"\D", "", db.get_site("phone_cc", "") or "")
        if not cc:
            raise HTTPException(400, "Add the country code, for example +237 6…")
        digits = cc + digits.lstrip("0")
    if not 8 <= len(digits) <= 15:
        raise HTTPException(400, "That phone number doesn't look right")
    return "+" + digits


@app.patch("/api/persons/{pid}")
def update_person(pid: int, body: dict = Body(...), s: Session = Depends(session)):
    p = db.q1("SELECT * FROM persons WHERE id=?", pid)
    if not p:
        raise HTTPException(404, "Person not found")
    need_album(s, p["album_id"], edit=True)
    with db.tx() as c:
        if "name" in body:
            c.execute("UPDATE persons SET name=? WHERE id=?", ((body["name"] or "").strip()[:60] or None, pid))
        if "phone" in body:
            need_owner(s)
            c.execute("UPDATE persons SET phone=? WHERE id=?", (_clean_phone(body["phone"]), pid))
        if "email" in body:
            need_owner(s)
            c.execute("UPDATE persons SET email=? WHERE id=?", (_clean_email(body["email"]), pid))
        if "pin" in body:
            pin = re.sub(r"\s+", "", str(body["pin"] or ""))
            if not re.fullmatch(r"\d{6,12}", pin):
                raise HTTPException(400, "Use 6 to 12 numbers for the password")
            c.execute("UPDATE persons SET share_pin=? WHERE id=?", (pin, pid))
            if p["share_token"]:
                _link_fails.pop(p["share_token"], None)
        if "cover" in body:
            try:
                fid = int(body["cover"])
            except (TypeError, ValueError):
                raise HTTPException(400, "Pick one of this person's faces")
            if not c.execute("SELECT 1 FROM faces WHERE id=? AND person_id=?", (fid, pid)).fetchone():
                raise HTTPException(400, "Pick one of this person's faces")
            c.execute("UPDATE persons SET cover_face_id=? WHERE id=?", (fid, pid))
    r = db.q1("SELECT share_pin, phone, email FROM persons WHERE id=?", pid)
    return {"ok": True, "share_pin": r["share_pin"], "phone": r["phone"], "email": r["email"]} if r else {"ok": True}


@app.post("/api/persons/{pid}/merge")
def merge(pid: int, body: dict = Body(...), s: Session = Depends(session)):
    """Move every face of `other` into this person (the user said they're the same)."""
    p = db.q1("SELECT * FROM persons WHERE id=?", pid)
    o = db.q1("SELECT * FROM persons WHERE id=?", int(body.get("other", 0)))
    if not p or not o or p["album_id"] != o["album_id"] or p["id"] == o["id"]:
        raise HTTPException(400, "Can't merge those")
    need_album(s, p["album_id"], edit=True)
    with db.tx() as c:
        c.execute("UPDATE faces SET person_id=?, locked=1 WHERE person_id=?", (pid, o["id"]))
        c.execute("UPDATE faces SET locked=1 WHERE person_id=?", (pid,))
        if not p["name"] and o["name"]:
            c.execute("UPDATE persons SET name=? WHERE id=?", (o["name"], pid))
        c.execute("DELETE FROM persons WHERE id=?", (o["id"],))
    return {"ok": True, "id": pid}


@app.post("/api/persons/dismiss")
def dismiss(body: dict = Body(...), s: Session = Depends(session)):
    a, b = sorted((int(body.get("a", 0)), int(body.get("b", 0))))
    pa = db.q1("SELECT album_id FROM persons WHERE id=?", a)
    pb = db.q1("SELECT album_id FROM persons WHERE id=?", b)
    if not pa or not pb or pa["album_id"] != pb["album_id"]:
        raise HTTPException(404, "Person not found")
    need_album(s, pa["album_id"], edit=True)
    with db.tx() as c:
        c.execute("INSERT OR IGNORE INTO dismissed(a, b) VALUES (?,?)", (a, b))
    return {"ok": True}


# ------------------------------------------------------------------ faces
def _face_or_404(fid: int):
    f = db.q1("SELECT * FROM faces WHERE id=?", fid)
    if not f:
        raise HTTPException(404, "Face not found")
    return f


def _regroup(aid: int) -> None:
    worker.regroup(aid)


@app.post("/api/faces/{fid}/remove")
def remove_face(fid: int, s: Session = Depends(session)):
    """'This is not them' - the face leaves this person and never comes back to them."""
    f = _face_or_404(fid)
    need_album(s, f["album_id"], edit=True)
    with db.tx() as c:
        if f["person_id"]:
            c.execute("INSERT OR IGNORE INTO rejects(face_id, person_id) VALUES (?,?)", (fid, f["person_id"]))
        c.execute("UPDATE faces SET person_id=NULL, locked=0 WHERE id=?", (fid,))
    _regroup(f["album_id"])
    return {"ok": True}


@app.post("/api/faces/{fid}/assign")
def assign_face(fid: int, body: dict = Body(...), s: Session = Depends(session)):
    """Put a face on a person (existing id, or a new person by name)."""
    f = _face_or_404(fid)
    aid = f["album_id"]
    need_album(s, aid, edit=True)
    with db.tx() as c:
        pid = body.get("person")
        if pid:
            t = c.execute("SELECT album_id FROM persons WHERE id=?", (int(pid),)).fetchone()
            if not t or t["album_id"] != aid:
                raise HTTPException(400, "Unknown person")
            pid = int(pid)
        else:
            pid = db.new_person(c, aid, (body.get("name") or "").strip()[:60] or None)
        # the same person can't be twice in one photo: free the other face
        c.execute("UPDATE faces SET person_id=NULL, locked=0 WHERE photo_id=? AND person_id=? AND id<>?",
                  (f["photo_id"], pid, fid))
        c.execute("DELETE FROM rejects WHERE face_id=? AND person_id=?", (fid, pid))
        c.execute("UPDATE faces SET person_id=?, locked=1, ignored=0 WHERE id=?", (pid, fid))
    _regroup(aid)
    return {"ok": True, "person": pid}


@app.post("/api/faces/{fid}/ignore")
def ignore_face(fid: int, s: Session = Depends(session)):
    f = _face_or_404(fid)
    need_album(s, f["album_id"], edit=True)
    with db.tx() as c:
        c.execute("UPDATE faces SET ignored=1, person_id=NULL, locked=0 WHERE id=?", (fid,))
    return {"ok": True}


@app.get("/api/albums/{aid}/unclear")
def unclear(aid: int, s: Session = Depends(session)):
    need_album(s, aid)
    rows = db.q("""SELECT id, photo_id, quality FROM faces WHERE album_id=? AND person_id IS NULL AND ignored=0
                   ORDER BY quality DESC LIMIT 400""", aid)
    return [dict(r) for r in rows]


@app.post("/api/albums/{aid}/regroup")
def regroup(aid: int, s: Session = Depends(session)):
    need_album(s, aid, edit=True)
    worker.regroup(aid, everything=True)
    return {"ok": True}


# ----------------------------------------------------------------- photos
@app.get("/api/albums/{aid}/photos")
def photos(aid: int, s: Session = Depends(session)):
    need_album(s, aid)
    rows = db.q("""SELECT p.id, p.filename, p.status, p.width, p.height,
                   (SELECT COUNT(*) FROM faces f WHERE f.photo_id=p.id AND f.ignored=0) faces
                   FROM photos p WHERE album_id=? ORDER BY p.id""", aid)
    return [dict(r) for r in rows]


@app.get("/api/photos/{phid}/faces")
def photo_faces(phid: int, s: Session = Depends(session)):
    ph = db.q1("SELECT * FROM photos WHERE id=?", phid)
    if not ph:
        raise HTTPException(404)
    need_album(s, ph["album_id"])
    labels = _labels(ph["album_id"])
    rows = db.q("SELECT id, x1, y1, x2, y2, person_id, locked, quality FROM faces WHERE photo_id=? AND ignored=0", phid)
    return {"photo": {"id": ph["id"], "filename": ph["filename"], "width": ph["width"], "height": ph["height"]},
            "faces": [{**dict(r), "name": labels.get(r["person_id"])} for r in rows]}


def _photo_allowed(request: Request, album_id: int, photo_id: int | None = None, face_id: int | None = None) -> bool:
    s = session(request)
    if s.can_see(album_id):
        return True
    tok = request.query_params.get("s")
    if tok and _share_unlocked(request, tok):
        p = db.q1("SELECT id, album_id FROM persons WHERE share_token=?", tok)
        if p and p["album_id"] == album_id:
            if photo_id is not None:
                return bool(db.q1("SELECT 1 FROM faces WHERE photo_id=? AND person_id=? AND ignored=0", photo_id, p["id"]))
            if face_id is not None:
                return bool(db.q1("SELECT 1 FROM faces WHERE id=? AND person_id=?", face_id, p["id"]))
    return False


@app.get("/api/photos/{phid}/{kind}")
def photo_file(phid: int, kind: str, request: Request):
    ph = db.q1("SELECT * FROM photos WHERE id=?", phid)
    if not ph or kind not in {"thumb", "view", "original"} or not _photo_allowed(request, ph["album_id"], photo_id=phid):
        raise HTTPException(404)
    adir = db.DATA_DIR / "albums" / str(ph["album_id"])
    if kind == "original":
        return FileResponse(adir / "originals" / f"{phid}{ph['ext']}", filename=ph["filename"])
    p = adir / ("thumbs" if kind == "thumb" else "view") / f"{phid}.jpg"
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


@app.get("/api/faces/{fid}/img")
def face_img(fid: int, request: Request):
    f = db.q1("SELECT album_id FROM faces WHERE id=?", fid)
    if not f or not _photo_allowed(request, f["album_id"], face_id=fid):
        raise HTTPException(404)
    p = db.DATA_DIR / "albums" / str(f["album_id"]) / "faces" / f"{fid}.jpg"
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


# ------------------------------------------------------------- find me
@app.post("/api/albums/{aid}/find")
async def find_me(aid: int, file: UploadFile = File(...), s: Session = Depends(session)):
    """Selfie search. The selfie is analysed in memory and never saved."""
    need_album(s, aid)
    data = await file.read()
    try:
        im = worker.open_image(io.BytesIO(data))
    except Exception:
        raise HTTPException(400, "We couldn't read that picture. Try another one.")
    bgr = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)
    face = engine.ENGINE.best_face(bgr)
    del data, im, bgr
    if face is None:
        raise HTTPException(422, "We couldn't see a face. Face the light, remove sunglasses and try again.")
    rows = db.q("SELECT id, photo_id, person_id, emb FROM faces WHERE album_id=? AND ignored=0", aid)
    if not rows:
        return {"person": None, "photos": []}
    E = np.stack([np.frombuffer(r["emb"], dtype=np.float32) for r in rows])
    sims = E @ face.embedding
    # person score = mean of that person's 3 most similar faces
    per: dict = {}
    for r, sim in zip(rows, sims):
        if r["person_id"]:
            per.setdefault(r["person_id"], []).append(float(sim))
    best_pid, best = None, 0.0
    for pid, ss in per.items():
        sc = float(np.mean(sorted(ss, reverse=True)[:3]))
        if sc > best:
            best_pid, best = pid, sc
    photo_ids = {r["photo_id"] for r, sim in zip(rows, sims) if sim >= engine.SEARCH_SIM}
    person_out = None
    if best_pid and best >= engine.ASSIGN_SIM:
        photo_ids |= {r["photo_id"] for r in rows if r["person_id"] == best_pid}
        person_out = {"id": best_pid, "name": _labels(aid).get(best_pid)}
    ph = db.q(f"SELECT id, filename, width, height FROM photos WHERE id IN ({','.join('?' * len(photo_ids)) or 'NULL'}) ORDER BY id",
              *photo_ids)
    return {"person": person_out, "confidence": round(best, 3), "photos": [dict(r) for r in ph]}


# -------------------------------------------------------------- downloads
class _Sink(io.RawIOBase):
    def __init__(self):
        self.buf = bytearray()

    def writable(self):
        return True

    def write(self, b):
        self.buf += b
        return len(b)


def _safe(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
    return name[:80] or "Unnamed"


def _zip_stream(entries):
    sink = _Sink()
    with zipfile.ZipFile(sink, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as zf:
        for arc, path in entries:
            try:
                with open(path, "rb") as src, zf.open(arc, "w", force_zip64=True) as dst:
                    while chunk := src.read(1 << 20):
                        dst.write(chunk)
                        if len(sink.buf) > (1 << 20):
                            yield bytes(sink.buf)
                            sink.buf.clear()
            except FileNotFoundError:
                continue
            if sink.buf:
                yield bytes(sink.buf)
                sink.buf.clear()
    if sink.buf:
        yield bytes(sink.buf)


def _person_entries(aid: int, pid: int, folder: str):
    used: set = set()
    for r in db.q("""SELECT DISTINCT ph.id, ph.filename, ph.ext FROM photos ph JOIN faces f ON f.photo_id=ph.id
                     WHERE f.person_id=? AND f.ignored=0 ORDER BY ph.id""", pid):
        stem, ext = Path(r["filename"]).stem, Path(r["filename"]).suffix or r["ext"]
        name, n = f"{stem}{ext}", 1
        while name.lower() in used:
            n += 1
            name = f"{stem} ({n}){ext}"
        used.add(name.lower())
        yield f"{folder}/{name}", db.DATA_DIR / "albums" / str(aid) / "originals" / f"{r['id']}{r['ext']}"


def _zip_response(gen, filename: str):
    return StreamingResponse(gen, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/persons/{pid}/download")
def download_person(pid: int, request: Request):
    p = db.q1("SELECT * FROM persons WHERE id=?", pid)
    if not p:
        raise HTTPException(404)
    s = session(request)
    tok = request.query_params.get("s")
    if not s.can_see(p["album_id"]) and not (tok and hmac.compare_digest(tok, p["share_token"] or "")
                                               and _share_unlocked(request, tok)):
        raise HTTPException(404)
    name = _safe(_labels(p["album_id"])[pid])
    return _zip_response(_zip_stream(_person_entries(p["album_id"], pid, name)), f"{name}.zip")


@app.get("/api/albums/{aid}/download")
def download_all(aid: int, s: Session = Depends(session)):
    a = need_album(s, aid)
    labels = _labels(aid)
    stats = _person_stats(aid)
    min_photos = 1

    def entries():
        used = set()
        for pid in sorted(stats, key=lambda k: labels[k].lower()):
            if stats[pid]["photos"] < min_photos:
                continue
            folder = _safe(labels[pid])
            base, n = folder, 1
            while folder.lower() in used:
                n += 1
                folder = f"{base} ({n})"
            used.add(folder.lower())
            yield from _person_entries(aid, pid, f"Sorted_Photos/{folder}")

    return _zip_response(_zip_stream(entries()), f"{_safe(a['name'])} - Sorted_Photos.zip")


# ----------------------------------------------------------------- share
@app.post("/api/persons/{pid}/new-pin")
def new_pin(pid: int, s: Session = Depends(session)):
    """Make a new password for this person's link (the old one stops working)."""
    p = db.q1("SELECT * FROM persons WHERE id=?", pid)
    if not p:
        raise HTTPException(404, "Person not found")
    need_album(s, p["album_id"], edit=True)
    pin = db.new_pin()
    with db.tx() as c:
        c.execute("UPDATE persons SET share_pin=?, share_token=? WHERE id=?", (pin, secrets.token_urlsafe(12), pid))
    r = db.q1("SELECT share_token, share_pin FROM persons WHERE id=?", pid)
    return {"share_token": r["share_token"], "share_pin": r["share_pin"]}


@app.post("/api/share/{token}/unlock")
def share_unlock(token: str, request: Request, response: Response, body: dict = Body(...)):
    _rate_limit(_client_ip(request))
    p = db.q1("SELECT share_pin FROM persons WHERE share_token=?", token)
    if not p:
        raise HTTPException(404, "This link is no longer available")
    if _link_locked(token):
        raise HTTPException(429, "Too many wrong passwords for this link. Please wait 30 minutes, "
                                 "or ask the person who sent it for a new link.")
    pin = re.sub(r"\D", "", str(body.get("pin", "")))[:20]
    if not pin or not hmac.compare_digest(pin, p["share_pin"] or ""):
        _link_fails.setdefault(token, []).append(time.time())
        raise HTTPException(401, "Wrong password. Check the message you received and try again.")
    _attempts.pop(_client_ip(request), None)
    _link_fails.pop(token, None)
    tokens = [t for t in _unlocked_tokens(request) if t.split(".")[0] != token][-19:] + [f"{token}.{_pinv(p['share_pin'])}"]
    response.set_cookie("fs_share", _sign({"t": tokens, "exp": time.time() + 30 * 86400}),
                        max_age=30 * 86400, httponly=True, samesite="lax", secure=_https(request))
    return {"ok": True}


@app.get("/api/share/{token}")
def share_info(token: str, request: Request):
    p = db.q1("SELECT * FROM persons WHERE share_token=?", token)
    if not p:
        raise HTTPException(404, "This link is no longer available")
    a = db.q1("SELECT name FROM albums WHERE id=?", p["album_id"])
    if not _share_unlocked(request, token):
        return JSONResponse({"locked": True, "album_name": a["name"] if a else ""}, status_code=401)
    d = _person_detail(p)
    d.pop("faces")
    d["album_name"] = a["name"] if a else ""
    return d


# ------------------------------------------------------- links export
def _base_url(request: Request) -> str:
    f = db.DATA_DIR / "public_url.txt"
    u = PUBLIC_URL or (f.read_text().strip() if f.exists() else "")
    return (u if u.startswith("https://") else str(request.base_url)).rstrip("/")


def _csv_cell(v) -> str:
    v = str(v if v is not None else "")
    if v[:1] in ("=", "+", "-", "@", "\t", "\r"):     # stop spreadsheets running it as a formula
        v = "'" + v
    return '"' + v.replace('"', '""') + '"'


@app.get("/api/albums/{aid}/links.csv")
def links_csv(aid: int, request: Request, s: Session = Depends(session)):
    """Everyone's personal link and password, ready to send in one go (owner only)."""
    need_owner(s)
    a = need_album(s, aid)
    base = _base_url(request)
    labels = _labels(aid)
    stats = _person_stats(aid)
    rows = ["Name,Photos,Phone,Email,Link,Password,Message"]
    for pid in sorted(stats, key=lambda k: labels[k].lower()):
        p = db.q1("SELECT * FROM persons WHERE id=?", pid)
        msg = compose_message(a, p, labels[pid], base)
        rows.append(",".join(_csv_cell(v) for v in (labels[pid], stats[pid]["photos"], p["phone"], p["email"],
                                                    f"{base}/s/{p['share_token']}", p["share_pin"], msg)))
    data = "\ufeff" + "\r\n".join(rows) + "\r\n"
    return Response(data, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{_safe(a["name"])} - links and passwords.csv"',
                             "Cache-Control": "no-store"})


# ------------------------------------------------- sending links to people
DEFAULT_MESSAGE = "Here are your photos from {album}."
DEFAULT_SUBJECT = "Your photos from {album}"


def _fill(text: str, album: str, name: str) -> str:
    return text.replace("{album}", album).replace("{name}", name)


def compose_message(a, p, label: str, base: str) -> str:
    """Your message first, then the link, then the password (always in that order)."""
    named = bool(p["name"])
    intro = _fill(a["message"] or DEFAULT_MESSAGE, a["name"], label if named else "")
    intro = re.sub(r"\s+([,.!?])", r"\1", intro).strip()
    if named and "{name}" not in (a["message"] or ""):
        intro = f"Hi {label}! {intro}"
    return f"{intro}\n\n{base}/s/{p['share_token']}\nPassword: {p['share_pin']}"


@app.get("/api/albums/{aid}/contacts")
def contacts(aid: int, request: Request, s: Session = Depends(session)):
    """Everyone in the album with their contact details and ready-made message (owner only)."""
    need_owner(s)
    a = need_album(s, aid)
    base = _base_url(request)
    labels, stats = _labels(aid), _person_stats(aid)
    out = []
    for pid in sorted(stats, key=lambda k: (not db.q1("SELECT name FROM persons WHERE id=?", k)["name"], labels[k].lower())):
        p = db.q1("SELECT * FROM persons WHERE id=?", pid)
        out.append({"id": pid, "name": labels[pid], "named": bool(p["name"]), "num": p["num"] or pid, "photos": stats[pid]["photos"],
                    "cover": _cover(pid, p["cover_face_id"]), "phone": p["phone"] or "", "email": p["email"] or "",
                    "sent_at": p["sent_at"], "message": compose_message(a, p, labels[pid], base)})
    return {"people": out, "message": a["message"] or DEFAULT_MESSAGE, "subject": a["subject"] or DEFAULT_SUBJECT,
            "mail_ready": _mail_ready(), "phone_cc": db.get_site("phone_cc", "")}


@app.post("/api/persons/{pid}/sent")
def mark_sent(pid: int, s: Session = Depends(session)):
    need_owner(s)
    with db.tx() as c:
        c.execute("UPDATE persons SET sent_at=? WHERE id=?", (time.time(), pid))
    return {"ok": True}


# email through the owner's own mail account (for example Gmail with an app password)
def _mail_cfg() -> dict:
    return {k: db.get_site("smtp_" + k, "") or "" for k in ("host", "port", "user", "pass", "from")}


def _mail_ready() -> bool:
    c = _mail_cfg()
    return bool(c["host"] and c["user"] and c["pass"])


def _smtp_connect():
    """Log in to the owner's mail server, always over an encrypted connection."""
    c = _mail_cfg()
    port = int(c["port"] or 587)
    if port == 465:
        conn = smtplib.SMTP_SSL(c["host"], port, timeout=30)
    else:
        conn = smtplib.SMTP(c["host"], port, timeout=30)
        conn.ehlo()
        if conn.has_extn("starttls"):
            conn.starttls()
            conn.ehlo()
        elif c["host"] not in ("localhost", "127.0.0.1"):
            conn.close()
            raise smtplib.SMTPException("no secure connection offered")
    try:
        conn.login(c["user"], c["pass"])
    except (smtplib.SMTPAuthenticationError, smtplib.SMTPServerDisconnected) as e:
        raise smtplib.SMTPAuthenticationError(535, str(e))
    return conn


def _smtp_send(to: str, subject: str, body: str, conn=None):
    c = _mail_cfg()
    msg = EmailMessage()
    msg["From"] = formataddr((c["from"] or "FaceSort", c["user"]))
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body + "\n\nThis link and password are only for you. Please don't share them.")
    own = conn is None
    if own:
        conn = _smtp_connect()
    try:
        conn.send_message(msg)
    finally:
        if own:
            conn.quit()


@app.get("/api/mail")
def mail_get(s: Session = Depends(session)):
    need_owner(s)
    c = _mail_cfg()
    return {"host": c["host"], "port": c["port"] or "587", "user": c["user"], "from": c["from"],
            "has_pass": bool(c["pass"]), "ready": _mail_ready()}


@app.patch("/api/mail")
def mail_set(body: dict = Body(...), s: Session = Depends(session)):
    need_owner(s)
    for k, n in (("host", 120), ("user", 254), ("from", 80)):
        if k in body:
            v = re.sub(r"[\r\n]", "", str(body[k] or "")).strip()[:n]
            db.set_site("smtp_" + k, v or None)
    if "port" in body:
        port = str(body["port"] or "").strip()
        if port and not port.isdigit():
            raise HTTPException(400, "Use port 587 (or 465)")
        db.set_site("smtp_port", port or None)
    if body.get("pass"):                       # the password is never sent back
        db.set_site("smtp_pass", re.sub(r"\s+", "", str(body["pass"]))[:200])
    if body.get("clear_pass"):
        db.set_site("smtp_pass", None)
    return mail_get(s)


@app.post("/api/mail/test")
def mail_test(body: dict = Body(...), s: Session = Depends(session)):
    need_owner(s)
    if not _mail_ready():
        raise HTTPException(400, "Fill in the email settings first")
    to = _clean_email(body.get("to"))
    try:
        _smtp_send(to, "FaceSort test email", "It works! FaceSort can now send photo links by email.")
    except Exception as e:
        log.warning("test email failed: %s", e)
        raise HTTPException(400, f"Couldn't send: {_mail_error(e)}")
    return {"ok": True}


def _mail_error(e: Exception) -> str:
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return "the email or app password was not accepted"
    if isinstance(e, (OSError, smtplib.SMTPConnectError)):
        return "couldn't reach the mail server (check the server name and port)"
    return "the mail server refused it"


_sending: dict[int, dict] = {}
SEND_PAUSE = float(os.getenv("FACESORT_SEND_PAUSE", "1.2"))


@app.post("/api/albums/{aid}/send-email")
def send_emails(aid: int, request: Request, body: dict = Body(...), s: Session = Depends(session)):
    """Email every person (with an email address) their own link and password."""
    need_owner(s)
    a = need_album(s, aid)
    if not _mail_ready():
        raise HTTPException(400, "Set up email sending first")
    st = _sending.get(aid)
    if st and st.get("running"):
        raise HTTPException(409, "Already sending")
    only_new = bool(body.get("only_unsent", True))
    base, labels, stats = _base_url(request), _labels(aid), _person_stats(aid)
    todo = []
    for pid in stats:
        p = db.q1("SELECT * FROM persons WHERE id=?", pid)
        if p["email"] and not (only_new and p["sent_at"]):
            todo.append((pid, p["email"], compose_message(a, p, labels[pid], base),
                         _fill(a["subject"] or DEFAULT_SUBJECT, a["name"], labels[pid])))
    st = _sending[aid] = {"running": True, "total": len(todo), "sent": 0, "failed": 0, "error": ""}

    def run():
        conn = None
        try:
            conn = _smtp_connect()
            for pid, to, body_text, subject in todo:
                try:
                    _smtp_send(to, subject, body_text, conn)
                    with db.tx() as cx:
                        cx.execute("UPDATE persons SET sent_at=? WHERE id=?", (time.time(), pid))
                    st["sent"] += 1
                except Exception as e:
                    st["failed"] += 1
                    st["error"] = _mail_error(e)
                time.sleep(SEND_PAUSE)     # gentle pace so the mail provider doesn't block it
        except Exception as e:
            st["error"] = _mail_error(e)
            st["failed"] = st["total"] - st["sent"]
        finally:
            st["running"] = False
            try:
                conn and conn.quit()
            except Exception:
                pass

    threading.Thread(target=run, daemon=True).start()
    return st


@app.get("/api/albums/{aid}/send-email")
def send_status(aid: int, s: Session = Depends(session)):
    need_owner(s)
    need_album(s, aid)
    return _sending.get(aid) or {"running": False, "total": 0, "sent": 0, "failed": 0, "error": ""}


# ---------------------------------------------------------- start page
SITE_DIR = db.DATA_DIR / "site"
SITE_DIR.mkdir(exist_ok=True)
MAX_HERO = 6


def _hero_files() -> list[Path]:
    return sorted(SITE_DIR.glob("hero_*.jpg"), key=lambda p: p.stat().st_mtime)


def _stat_ver(p: Path) -> int:
    return int(p.stat().st_mtime) if p.exists() else 0


@app.get("/api/site")
def site_info():
    """What the public start page shows: name, colour, logo, photos, approved reviews, speed."""
    logo = SITE_DIR / "logo.png"
    reviews = db.q("SELECT rating, text, name, created FROM reviews WHERE approved=1 ORDER BY created DESC LIMIT 9")
    avg = db.q1("SELECT AVG(rating) a, COUNT(*) n FROM reviews WHERE approved=1")
    totals = db.q1("SELECT COUNT(*) n, AVG(size) s FROM photos WHERE status='done'")
    people = db.q1("SELECT COUNT(DISTINCT person_id) n FROM faces WHERE person_id IS NOT NULL AND ignored=0")["n"]
    sp = worker.seconds_per_photo()
    return {
        "name": db.get_site("name", ""),
        "tagline": db.get_site("tagline", ""),
        "color": db.get_site("color", ""),
        "phone_cc": db.get_site("phone_cc", ""),
        "logo": f"/api/site/logo?v={_stat_ver(logo)}" if logo.exists() else "",
        "hero": [f"/api/site/hero/{p.stem.split('_', 1)[1]}" for p in _hero_files()],
        "reviews": [dict(r) for r in reviews],
        "rating": {"avg": round(avg["a"], 1) if avg["a"] else None, "count": avg["n"]},
        "stats": {"photos": totals["n"], "people": people},
        "avg_photo_bytes": int(totals["s"]) if totals["s"] else 5_000_000,
        "sec_per_photo": round(sp, 2) if sp else None,
    }


@app.patch("/api/site")
def site_update(body: dict = Body(...), s: Session = Depends(session)):
    need_owner(s)
    if "name" in body:
        db.set_site("name", (str(body["name"] or "").strip()[:60]) or None)
    if "tagline" in body:
        db.set_site("tagline", (str(body["tagline"] or "").strip()[:120]) or None)
    if "phone_cc" in body:
        cc = re.sub(r"\D", "", str(body["phone_cc"] or ""))[:4]
        db.set_site("phone_cc", cc or None)
    if "color" in body:
        c = str(body["color"] or "").strip()
        if c and not re.fullmatch(r"#[0-9a-fA-F]{6}", c):
            raise HTTPException(400, "Pick a colour")
        db.set_site("color", c or None)
    return site_info()


def _site_image(data: bytes, max_side: int, logo: bool):
    from PIL import Image, ImageOps
    try:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
        im.load()
    except Exception:
        raise HTTPException(400, "That file isn't a photo we can read")
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    out = io.BytesIO()
    if logo:
        im.convert("RGBA").save(out, "PNG", optimize=True)
    else:                       # saved fresh: no camera, date or GPS details are kept
        im.convert("RGB").save(out, "JPEG", quality=84, progressive=True)
    return out.getvalue()


@app.post("/api/site/logo")
async def site_logo(file: UploadFile = File(...), s: Session = Depends(session)):
    need_owner(s)
    data = await file.read()
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(400, "Logo is too big (8 MB max)")
    (SITE_DIR / "logo.png").write_bytes(_site_image(data, 320, logo=True))
    return site_info()


@app.delete("/api/site/logo")
def site_logo_delete(s: Session = Depends(session)):
    need_owner(s)
    (SITE_DIR / "logo.png").unlink(missing_ok=True)
    return site_info()


@app.get("/api/site/logo")
def site_logo_file():
    p = SITE_DIR / "logo.png"
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.post("/api/site/hero")
async def site_hero_add(file: UploadFile = File(...), s: Session = Depends(session)):
    need_owner(s)
    if len(_hero_files()) >= MAX_HERO:
        raise HTTPException(400, f"Up to {MAX_HERO} start-page photos. Remove one first.")
    data = await file.read()
    if len(data) > 40 * 1024 * 1024:
        raise HTTPException(400, "Photo is too big")
    (SITE_DIR / f"hero_{secrets.token_hex(6)}.jpg").write_bytes(_site_image(data, 1800, logo=False))
    return site_info()


def _hero_path(hid: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{12}", hid):
        raise HTTPException(404)
    p = SITE_DIR / f"hero_{hid}.jpg"
    if not p.exists():
        raise HTTPException(404)
    return p


@app.get("/api/site/hero/{hid}")
def site_hero_file(hid: str):
    return FileResponse(_hero_path(hid), media_type="image/jpeg", headers={"Cache-Control": "public, max-age=604800"})


@app.delete("/api/site/hero/{hid}")
def site_hero_delete(hid: str, s: Session = Depends(session)):
    need_owner(s)
    _hero_path(hid).unlink()
    return site_info()


# ---------------------------------------------------------------- reviews
@app.post("/api/share/{token}/review")
def review_add(token: str, request: Request, body: dict = Body(...)):
    """A guest says how it went. One review per personal link; the owner decides
    whether it appears on the start page."""
    p = db.q1("SELECT id, album_id FROM persons WHERE share_token=?", token)
    if not p or not _share_unlocked(request, token):
        raise HTTPException(404, "This link is no longer available")
    try:
        rating = int(body.get("rating"))
    except (TypeError, ValueError):
        rating = 0
    if not 1 <= rating <= 5:
        raise HTTPException(400, "Tap a star first")
    text = re.sub(r"\s+", " ", str(body.get("text") or "")).strip()[:300] or None
    name = re.sub(r"\s+", " ", str(body.get("name") or "")).strip()[:40] or None
    with db.tx() as c:
        c.execute("""INSERT INTO reviews(album_id, person_id, rating, text, name, created) VALUES (?,?,?,?,?,?)
                     ON CONFLICT(person_id) DO UPDATE SET rating=excluded.rating, text=excluded.text,
                     name=excluded.name, created=excluded.created, approved=0""",
                  (p["album_id"], p["id"], rating, text, name, time.time()))
    return {"ok": True}


@app.get("/api/reviews")
def reviews_list(s: Session = Depends(session)):
    need_owner(s)
    rows = db.q("""SELECT r.id, r.rating, r.text, r.name, r.approved, r.created, a.name album
                   FROM reviews r LEFT JOIN albums a ON a.id=r.album_id ORDER BY r.created DESC LIMIT 200""")
    return [dict(r) for r in rows]


@app.patch("/api/reviews/{rid}")
def review_update(rid: int, body: dict = Body(...), s: Session = Depends(session)):
    need_owner(s)
    with db.tx() as c:
        c.execute("UPDATE reviews SET approved=? WHERE id=?", (int(bool(body.get("approved"))), rid))
    return {"ok": True}


@app.delete("/api/reviews/{rid}")
def review_delete(rid: int, s: Session = Depends(session)):
    need_owner(s)
    with db.tx() as c:
        c.execute("DELETE FROM reviews WHERE id=?", (rid,))
    return {"ok": True}


# ------------------------------------------------------- connection test
_speed_hits: dict[str, list[float]] = {}


def _speed_limit(request: Request) -> None:
    ip, now = _client_ip(request), time.time()
    hist = [t for t in _speed_hits.get(ip, []) if now - t < 600]
    if len(hist) >= 12:
        raise HTTPException(429, "Please try again in a few minutes")
    _speed_hits[ip] = hist + [now]
    if len(_speed_hits) > 5000:
        _speed_hits.clear()


@app.post("/api/speed")
async def speed_upload(request: Request):
    """Receives (and throws away) a small test upload, to estimate upload time."""
    _speed_limit(request)
    n = 0
    async for chunk in request.stream():
        n += len(chunk)
        if n > 3 * 1024 * 1024:
            raise HTTPException(413, "Too much")
    return {"bytes": n}


@app.get("/api/speed")
def speed_test(request: Request, kb: int = 1024):
    """Random bytes the browser times, to estimate how long a download will take."""
    _speed_limit(request)
    kb = max(64, min(int(kb), 3072))
    return Response(os.urandom(kb * 1024), media_type="application/octet-stream",
                    headers={"Cache-Control": "no-store", "Content-Encoding": "identity"})


# ------------------------------------------------------------- pages
@app.get("/api/config")
def config():
    """The internet address written by go_online (used for links you send)."""
    f = db.DATA_DIR / "public_url.txt"
    url = PUBLIC_URL or (f.read_text().strip() if f.exists() else "")
    return {"public_url": url if url.startswith("https://") else ""}


@app.get("/api/health")
def health():
    return {"ok": True, **worker.status()}


def _index() -> HTMLResponse:
    return HTMLResponse((STATIC / "index.html").read_text(encoding="utf-8"),
                        headers={"Cache-Control": "no-cache"})


@app.get("/", response_class=HTMLResponse)
def index():
    return _index()


@app.get("/s/{token}", response_class=HTMLResponse)
def share_page(token: str):
    return _index()


_PRIVACY_FIELDS = {   # fill these in once in the server settings (.env)
    "[NAME OF PERSON OR SCHOOL]": "FACESORT_PRIVACY_NAME",
    "[EMAIL OR PHONE]": "FACESORT_PRIVACY_CONTACT",
    "[GERMANY / FINLAND]": "FACESORT_SERVER_COUNTRY",
    "[YOUR COUNTRY'S DATA PROTECTION AUTHORITY]": "FACESORT_PRIVACY_AUTHORITY",
    "[DATE]": "FACESORT_PRIVACY_DATE",
}


@app.get("/privacy", response_class=HTMLResponse)
def privacy():
    import html
    page = (STATIC / "privacy.html").read_text(encoding="utf-8")
    for placeholder, env in _PRIVACY_FIELDS.items():
        v = os.getenv(env, "").strip()
        if v:
            page = page.replace(f'<span class="fill">{placeholder}</span>', html.escape(v))
    return HTMLResponse(page, headers={"Cache-Control": "no-cache"})


@app.exception_handler(HTTPException)
async def _http_error(request: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail or "Something went wrong"}, status_code=exc.status_code,
                        headers=getattr(exc, "headers", None))


CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; "
       "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


def _own_hosts(request: Request) -> set[str]:
    """Addresses this site answers on (direct, through the proxy, or the public link)."""
    hosts = {request.headers.get("host", "").lower()}
    if _is_proxy(request.client.host if request.client else ""):
        hosts.add(request.headers.get("x-forwarded-host", "").lower())
    f = db.DATA_DIR / "public_url.txt"
    for u in (PUBLIC_URL, f.read_text().strip() if f.exists() else ""):
        if u:
            hosts.add(re.sub(r"^https?://", "", u).split("/")[0].lower())
    hosts.discard("")
    return hosts


@app.middleware("http")
async def _security(request: Request, call_next):
    # 1) changes must come from this site's own pages (blocks cross-site requests)
    if request.method in _UNSAFE:
        origin = request.headers.get("origin")
        if origin and re.sub(r"^https?://", "", origin).rstrip("/").lower() not in _own_hosts(request):
            return JSONResponse({"error": "Request blocked"}, status_code=403)
        # 2) refuse oversized requests before reading them
        try:
            if int(request.headers.get("content-length") or 0) > MAX_REQUEST_MB * 1024 * 1024:
                return JSONResponse({"error": f"Too much at once (over {MAX_REQUEST_MB} MB)"}, status_code=413)
        except ValueError:
            return JSONResponse({"error": "Bad request"}, status_code=400)
    resp = await call_next(request)
    h = resp.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("Referrer-Policy", "no-referrer")
    h.setdefault("X-Frame-Options", "DENY")
    h.setdefault("Content-Security-Policy", CSP)
    h.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=(), usb=()")
    h.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    h.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    h.setdefault("X-Robots-Tag", "noindex, nofollow")
    if _https(request):
        h.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
    if request.url.path.startswith("/api/") and "cache-control" not in h:
        h["Cache-Control"] = "no-store"
    return resp


app.mount("/static", StaticFiles(directory=STATIC), name="static")
