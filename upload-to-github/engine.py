"""FaceSort engine: face detection, face fingerprints (embeddings) and grouping.

Model: InsightFace "buffalo_l" (RetinaFace/SCRFD-10G detector + ArcFace ResNet50
trained on WebFace600K). It is the strongest *freely downloadable* general model
pack, but InsightFace's pretrained models are licensed for NON-COMMERCIAL use only.
"""
from __future__ import annotations

import os
import queue
import threading
from dataclasses import dataclass

import cv2
import numpy as np

# ---------------------------------------------------------------- settings
# Every number below can be overridden with an environment variable.
DET_SIZES = [int(s) for s in os.getenv("FACESORT_DET_SIZES", "640,1280").split(",") if s.strip()]
MAX_SIDE = int(os.getenv("FACESORT_MAX_SIDE", "3200"))        # images are downscaled to this before detection
MIN_DET_SCORE = float(os.getenv("FACESORT_MIN_DET_SCORE", "0.60"))
MIN_FACE_PX = int(os.getenv("FACESORT_MIN_FACE_PX", "28"))     # faces smaller than this (eye-to-mouth box) are ignored

# Grouping thresholds (cosine similarity between L2-normalised ArcFace embeddings).
ASSIGN_SIM = float(os.getenv("FACESORT_ASSIGN_SIM", "0.42"))  # face -> existing group
MERGE_SIM = float(os.getenv("FACESORT_MERGE_SIM", "0.50"))    # group <-> group automatic merge
SUGGEST_SIM = float(os.getenv("FACESORT_SUGGEST_SIM", "0.34")) # "may be the same person" suggestions
SEARCH_SIM = float(os.getenv("FACESORT_SEARCH_SIM", "0.40"))  # selfie search, per face

# Speed: on big servers several copies of the model work side by side.
CPUS = os.cpu_count() or 2
MODEL_COPIES = int(os.getenv("FACESORT_MODEL_COPIES", "0")) or (1 if CPUS <= 4 else min(4, CPUS // 4))


@dataclass
class DetectedFace:
    bbox: tuple[float, float, float, float]   # x1, y1, x2, y2 in the *processing* image
    score: float
    quality: float                            # 0..1, higher = sharper / bigger / more frontal
    embedding: np.ndarray                     # (512,) float32, L2-normalised
    crop: np.ndarray                          # BGR face thumbnail


class FaceEngine:
    """Thread-safe lazy wrapper around the InsightFace models."""

    def __init__(self, threads: int = 0) -> None:
        self._lock = threading.Lock()
        self._det = None
        self._rec = None
        self._threads = threads

    # -------------------------------------------------------------- loading
    def load(self) -> None:
        with self._lock:
            if self._det is not None:
                return
            from insightface.app import FaceAnalysis

            providers = ["CPUExecutionProvider"]
            try:
                import onnxruntime as ort
                if "CUDAExecutionProvider" in ort.get_available_providers():
                    providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
            except Exception:
                pass
            extra = {}
            if self._threads:
                import onnxruntime as ort
                so = ort.SessionOptions()
                so.intra_op_num_threads = self._threads
                so.inter_op_num_threads = 1
                extra["sess_options"] = so
            app = FaceAnalysis(
                name=os.getenv("FACESORT_MODEL", "buffalo_l"),
                root=os.getenv("FACESORT_MODEL_DIR", "~/.insightface"),
                allowed_modules=["detection", "recognition"],
                providers=providers,
                **extra,
            )
            app.prepare(ctx_id=0 if providers[0].startswith("CUDA") else -1,
                        det_size=(DET_SIZES[0], DET_SIZES[0]), det_thresh=0.5)
            self._det = app.models["detection"]
            self._rec = app.models["recognition"]

    @property
    def ready(self) -> bool:
        return self._det is not None

    # ------------------------------------------------------------ detection
    def _detect(self, img: np.ndarray):
        sizes = [(s, s) for s in DET_SIZES]
        # small images gain nothing from huge detector inputs
        longest = max(img.shape[:2])
        sizes = [sz for sz in sizes if sz[0] <= max(longest, DET_SIZES[0])] or [sizes[0]]
        try:
            return self._det.detect(img, input_size=sizes)
        except TypeError:  # older insightface: single size only
            return self._det.detect(img, input_size=sizes[-1])

    def _embed(self, img: np.ndarray, kps_list) -> np.ndarray:
        from insightface.utils import face_align

        crops = [face_align.norm_crop(img, landmark=k, image_size=112) for k in kps_list]
        flips = [c[:, ::-1, :].copy() for c in crops]
        feats = []
        for i in range(0, len(crops), 32):
            a = self._rec.get_feat(crops[i:i + 32])
            b = self._rec.get_feat(flips[i:i + 32])
            feats.append(a + b)          # flip test-time augmentation
        f = np.vstack(feats).astype(np.float32)
        f /= np.linalg.norm(f, axis=1, keepdims=True) + 1e-9
        return f

    def analyze(self, img: np.ndarray) -> list[DetectedFace]:
        """Find every usable face in a BGR image (already orientation-corrected)."""
        self.load()
        h, w = img.shape[:2]
        scale = min(1.0, MAX_SIDE / max(h, w))
        if scale < 1.0:
            img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        with self._lock:  # onnxruntime sessions are shared; keep one job at a time
            bboxes, kpss = self._detect(img)
            if bboxes is None or len(bboxes) == 0 or kpss is None:
                return []
            keep = []
            for i, b in enumerate(bboxes):
                x1, y1, x2, y2, sc = [float(v) for v in b[:5]]
                if sc < MIN_DET_SCORE:
                    continue
                if min(x2 - x1, y2 - y1) < MIN_FACE_PX:
                    continue
                keep.append(i)
            if not keep:
                return []
            embs = self._embed(img, [kpss[i] for i in keep])

        faces = []
        for j, i in enumerate(keep):
            x1, y1, x2, y2, sc = [float(v) for v in bboxes[i][:5]]
            kps = kpss[i]
            faces.append(DetectedFace(
                bbox=(x1 / scale, y1 / scale, x2 / scale, y2 / scale),
                score=sc,
                quality=_quality(img, (x1, y1, x2, y2), kps, sc),
                embedding=embs[j],
                crop=_crop(img, (x1, y1, x2, y2)),
            ))
        return faces

    def best_face(self, img: np.ndarray) -> DetectedFace | None:
        """For selfies: the largest, clearest face."""
        faces = self.analyze(img)
        if not faces:
            return None
        return max(faces, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]) * (0.5 + f.quality))


def _quality(img, box, kps, score) -> float:
    x1, y1, x2, y2 = box
    size = min(x2 - x1, y2 - y1)
    size_q = float(np.clip((size - MIN_FACE_PX) / 90.0, 0, 1))
    le, re, nose = kps[0], kps[1], kps[2]
    eye_d = float(np.linalg.norm(re - le)) + 1e-6
    yaw = abs(float(nose[0] - (le[0] + re[0]) / 2)) / eye_d       # 0 = looking straight
    pose_q = float(np.clip(1.0 - (yaw - 0.15) / 0.5, 0, 1))
    xa, ya = int(max(0, x1)), int(max(0, y1))
    xb, yb = int(min(img.shape[1], x2)), int(min(img.shape[0], y2))
    blur_q = 0.5
    if xb - xa > 8 and yb - ya > 8:
        g = cv2.cvtColor(img[ya:yb, xa:xb], cv2.COLOR_BGR2GRAY)
        g = cv2.resize(g, (96, 96))
        blur_q = float(np.clip(cv2.Laplacian(g, cv2.CV_64F).var() / 300.0, 0, 1))
    return round(0.35 * size_q + 0.35 * pose_q + 0.15 * blur_q + 0.15 * float(score), 4)


def _crop(img, box, out=200) -> np.ndarray:
    x1, y1, x2, y2 = box
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    s = max(x2 - x1, y2 - y1) * 1.6
    a, b = int(cx - s / 2), int(cy - s / 2)
    c, d = int(cx + s / 2), int(cy + s / 2)
    h, w = img.shape[:2]
    pad = max(0, -a, -b, c - w, d - h)
    if pad:
        img = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(18, 14, 20))
        a, b, c, d = a + pad, b + pad, c + pad, d + pad
    return cv2.resize(img[b:d, a:c], (out, out), interpolation=cv2.INTER_AREA)


# ===================================================================== grouping
def _norm(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def group_faces(
    faces: list[dict],
    fixed: dict[int, int],
    rejects: set[tuple[int, int]],
    cannot: dict[int, set[int]] | None = None,
) -> dict[int, int | str]:
    """Group faces into people.

    faces   : [{id, photo_id, emb (512,), quality}] — every face that takes part
    fixed   : {face_id: person_id} faces whose person must not change (seeds)
    rejects : {(face_id, person_id)} the user said "this face is NOT this person"
    cannot  : {face_id: {face_id, ...}} faces that must never share a group

    Returns {face_id: person_id or "new:<n>"} for every non-fixed face that found
    a group. Faces left out stay unassigned ("unclear").

    Accuracy rules:
      * two faces from the same photo are never the same person;
      * clear faces are placed first so they seed the groups;
      * a face only joins a group when it is close to the group's average face;
      * groups that are clearly the same person are merged afterwards;
      * one refinement pass moves faces to the best group.
    """
    if not faces:
        return {}
    cannot = cannot or {}
    by_id = {f["id"]: f for f in faces}

    # Groups live in arrays so thousands of photos stay fast: row i of `sums`
    # is the weighted sum of group i's faces, row i of `cents` its unit average.
    cap = len(faces) + 1
    sums = np.zeros((cap, 512), np.float32)
    cents = np.zeros((cap, 512), np.float32)
    keys: list = []
    photos: list[set] = []
    members: list[list] = []
    is_fixed: list[bool] = []
    alive = np.zeros(cap, bool)
    row_of: dict = {}

    def new_group(key, fixed_flag=False) -> int:
        i = len(keys)
        keys.append(key)
        photos.append(set())
        members.append([])
        is_fixed.append(fixed_flag)
        alive[i] = True
        row_of[key] = i
        return i

    def add(i, f) -> None:
        sums[i] += f["emb"] * (0.5 + f["quality"])
        cents[i] = sums[i] / (np.linalg.norm(sums[i]) + 1e-9)
        photos[i].add(f["photo_id"])
        members[i].append(f["id"])

    def conflict(fid, i) -> bool:
        c = cannot.get(fid)
        return bool(c) and not c.isdisjoint(members[i])

    def allowed(f, i) -> bool:
        return (f["photo_id"] not in photos[i] and (f["id"], keys[i]) not in rejects
                and not conflict(f["id"], i))

    for fid, pid in fixed.items():
        f = by_id.get(fid)
        if f is None:
            continue
        i = row_of.get(pid)
        if i is None:
            i = new_group(pid, True)
        add(i, f)

    free = [f for f in faces if f["id"] not in fixed]
    free.sort(key=lambda f: -f["quality"])
    new_n = 0

    # 1) greedy assignment, clearest faces first
    for f in free:
        # blurry/side faces must be a bit more similar before we trust them
        need = ASSIGN_SIM + (0.06 if f["quality"] < 0.35 else 0.0)
        target = None
        n = len(keys)
        if n:
            sims = cents[:n] @ f["emb"]
            cand = np.nonzero(sims >= need)[0]
            for i in cand[np.argsort(-sims[cand])]:
                if allowed(f, i):
                    target = int(i)
                    break
        if target is None:
            new_n += 1
            target = new_group(f"new:{new_n}")
        add(target, f)

    # 2) merge groups that are clearly the same person (never merge two fixed people).
    #    Each pass merges the most similar pairs it can, then looks again.
    while True:
        idx = np.nonzero(alive[:len(keys)])[0]
        if len(idx) < 2:
            break
        C = cents[idx]
        pairs = []
        for s in range(0, len(idx), 1024):
            S = C[s:s + 1024] @ C.T
            r, c = np.nonzero(S >= MERGE_SIM)
            up = (r + s) < c
            for a, b, v in zip(r[up] + s, c[up], S[r[up], c[up]]):
                pairs.append((float(v), int(idx[a]), int(idx[b])))
        if not pairs:
            break
        pairs.sort(reverse=True)
        touched: set = set()
        merged = False
        for _, a, b in pairs:
            if a in touched or b in touched:
                continue
            if is_fixed[a] and is_fixed[b]:
                continue
            if photos[a] & photos[b]:
                continue
            if (any((m, keys[a]) in rejects or conflict(m, a) for m in members[b])
                    or any((m, keys[b]) in rejects for m in members[a])):
                continue
            keep, gone = (a, b) if (is_fixed[a] or len(members[a]) >= len(members[b])) else (b, a)
            sums[keep] += sums[gone]
            cents[keep] = sums[keep] / (np.linalg.norm(sums[keep]) + 1e-9)
            photos[keep] |= photos[gone]
            members[keep].extend(members[gone])
            alive[gone] = False
            touched.update((a, b))
            merged = True
        if not merged:
            break

    # 3) refinement: move each free face to its best group if clearly better
    live = np.nonzero(alive[:len(keys)])[0]
    assign: dict = {}
    for i in live:
        for m in members[i]:
            if m not in fixed:
                assign[m] = int(i)
    if not assign:
        return {}
    C = cents[live]
    pos = {int(i): p for p, i in enumerate(live)}
    fids = list(assign)
    E = np.stack([by_id[fid]["emb"] for fid in fids])
    best_j = np.empty(len(fids), np.int64)
    best_s = np.empty(len(fids), np.float32)
    cur_s = np.empty(len(fids), np.float32)
    cur_p = np.array([pos[assign[fid]] for fid in fids])
    for s in range(0, len(fids), 2048):
        S = E[s:s + 2048] @ C.T
        best_j[s:s + 2048] = S.argmax(axis=1)
        best_s[s:s + 2048] = S[np.arange(len(S)), best_j[s:s + 2048]]
        cur_s[s:s + 2048] = S[np.arange(len(S)), cur_p[s:s + 2048]]
    photo_sets = {int(i): set(photos[i]) for i in live}
    for n, fid in enumerate(fids):
        k, k2 = assign[fid], int(live[best_j[n]])
        f = by_id[fid]
        if (k2 != k and best_s[n] > cur_s[n] + 0.08 and f["photo_id"] not in photo_sets[k2]
                and (fid, keys[k2]) not in rejects and not conflict(fid, k2)):
            assign[fid] = k2
            photo_sets[k2].add(f["photo_id"])
            photo_sets[k].discard(f["photo_id"])

    # 4) drop a face from a group if it ended up far from that group's average
    out: dict[int, int | str] = {}
    for fid, i in assign.items():
        if len(members[i]) > 1 and float(cents[i] @ by_id[fid]["emb"]) < ASSIGN_SIM - 0.08:
            continue
        out[fid] = keys[i]
    return out


def suggestions(people: dict[int, np.ndarray], photos: dict[int, set], dismissed: set[tuple[int, int]]):
    """Pairs of people that may be the same person, best first."""
    keys = list(people.keys())
    if len(keys) < 2:
        return []
    cents = _norm(np.stack([people[k] for k in keys]).astype(np.float32))
    cand = []
    for s in range(0, len(keys), 1024):
        S = cents[s:s + 1024] @ cents.T
        r, c = np.nonzero(S >= SUGGEST_SIM)
        up = (r + s) < c
        cand.extend(zip(S[r[up], c[up]].tolist(), (r[up] + s).tolist(), c[up].tolist()))
    cand.sort(reverse=True)
    res = []
    for s, i, j in cand:
        a, b = keys[i], keys[j]
        if (min(a, b), max(a, b)) in dismissed:
            continue
        if photos.get(a, set()) & photos.get(b, set()):
            continue
        res.append((s, a, b))
        if len(res) >= 12:
            break
    return res


class EnginePool:
    """Several model copies; each photo borrows a free one."""

    def __init__(self, copies: int) -> None:
        threads = max(1, CPUS // copies) if copies > 1 else 0
        self._engines = [FaceEngine(threads) for _ in range(copies)]
        self._free: queue.Queue = queue.Queue()
        self._lock = threading.Lock()
        self._loaded = False
        self.copies = copies

    def load(self) -> None:
        with self._lock:
            if self._loaded:
                return
            for e in self._engines:
                e.load()
                self._free.put(e)
            self._loaded = True

    @property
    def ready(self) -> bool:
        return self._loaded

    def _run(self, fn, img):
        self.load()
        e = self._free.get()
        try:
            return getattr(e, fn)(img)
        finally:
            self._free.put(e)

    def analyze(self, img: np.ndarray) -> list[DetectedFace]:
        return self._run("analyze", img)

    def best_face(self, img: np.ndarray) -> DetectedFace | None:
        return self._run("best_face", img)


ENGINE = EnginePool(MODEL_COPIES)
