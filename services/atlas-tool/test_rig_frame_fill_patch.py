"""Frame to rig F3: the patch fill (`rig_frame_fill_patch`, `rig_frame_fill`'s `quality: "patch"`).

Run:  py test_rig_frame_fill_patch.py   (from services/atlas-tool, PYTHONPATH=../_shared:.)

No GPU, no R2: R2 is a dict with real preconditions (the lease reads it too), and nothing may reach a
GPU (`transport_for` is a tripwire). The cut is the F2 gate's fixture (`fixtures/rig_from_frame/parts/`),
plus a drawn part with a hatched print. Asserted:

- fill: the made pixels are copies of the part's own pixels (no colour a smear makes), only they change,
  a hatched print stays hatched where Telea smears it, and a part with nothing of its own to copy fails;
- capped: the child process answers what the fill does in this process; one that overruns its cap is
  stopped there, one that crashes or answers no picture fails, each saying why;
- job: a patch job fills each part on the CPU with no GPU touched, keeps the frame's own pixels and the
  silhouette, records no GPU time; a part whose fill fails keeps its CPU fill and says so, the others
  are filled;
- turns: a patch fill does not wait on a GPU redraw of the cut, nor that on it; two patch fills of a
  cut do not run at once;
- resume: a patch job its container left is taken on when read and finished;
- take: 🦴 Create rig takes a patch fill into the sheet's part like a redraw, and reports it as one;
- dependency: OpenCV is the contrib build, pinned, its shift-map there, never beside the plain build;
- a mutant planted per guard turns it red.
"""
from __future__ import annotations

import copy
import io
import json
import os
import re
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import rig_frame_fill as F
import rig_frame_fill_patch as patch
import rig_frame_parts as P
import storage
from iw_common import storage as shared_storage

FAILED: list[str] = []
QUIET = [False]
HERE = Path(__file__).resolve().parent
FIX = HERE / "fixtures" / "rig_from_frame"
PARTS = FIX / "parts"
PREFIX = "acme/game1"
DEADLINE = 30.0


def check(label: str, cond, detail: str = "") -> bool:
    if not QUIET[0]:
        print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + str(detail)}")
        if not cond:
            FAILED.append(label)
    return bool(cond)


def rgba(blob: bytes) -> np.ndarray:
    return np.array(Image.open(io.BytesIO(blob)).convert("RGBA"))


class Bucket:
    def __init__(self) -> None:
        self.o: dict[str, tuple[bytes, str]] = {}
        self.n = 0

    def put(self, k, b, c=None, *, if_match=None, if_none_match=None):
        if if_none_match == "*" and k in self.o:
            raise storage.Conflict(k)
        if if_match and if_match != "*" and (k not in self.o or self.o[k][1] != if_match):
            raise storage.Conflict(k)
        self.n += 1
        self.o[k] = (b, f'"e{self.n}"')
        return self.o[k][1]

    def get_with_etag(self, k):
        return self.o.get(k)

    def get(self, k):
        return self.o[k][0] if k in self.o else None

    def delete(self, k):
        return self.o.pop(k, None) is not None

    def list_keys(self, p, complete=True):
        return [{"key": k, "mtime": 0} for k in sorted(self.o) if k.startswith(p)]

    def list_prefixes(self, p, complete=True):
        return sorted({k[:len(p) + k[len(p):].index("/") + 1]
                       for k in self.o if k.startswith(p) and "/" in k[len(p):]})

    def doc(self, k):
        return json.loads(self.o[k][0])


R2 = Bucket()


def install(objects: dict | None = None) -> Bucket:
    global R2
    R2 = Bucket()
    for k, b in (objects or {}).items():
        R2.put(k, b)
    for mod in (storage, shared_storage):
        for name in ("put", "get_with_etag", "get", "delete", "list_keys", "list_prefixes"):
            setattr(mod, name, getattr(R2, name))
    return R2


request = json.loads((PARTS / "request.json").read_text(encoding="utf8"))
JOB = request["job"]
CUT_ROOT = f"{PREFIX}/rig-from-frame/{JOB}"
PLACE = {k: x for k, x in request.items() if k != "sheet"}
CUT_FILES = {
    f"{CUT_ROOT}/cut.json": (PARTS / "cut.json").read_bytes(),
    f"{CUT_ROOT}/frame.png": (FIX / "frame.png").read_bytes(),
    f"{CUT_ROOT}/labels.png": (PARTS / "labels.png").read_bytes(),
    f"{CUT_ROOT}/track.json": (FIX / "track.json").read_bytes(),
}
install(CUT_FILES)
REAL_BUILD = P.build
BUILT: dict = {}


def cached_build(v: dict, *, project_prefix: str, get):
    key = json.dumps([v["job"], v["scale"], v["origin"], v["matrices"], v["order"], v["merge"],
                      v["sources"]], sort_keys=True)
    if key not in BUILT:
        BUILT[key] = REAL_BUILD(v, project_prefix=project_prefix, get=get)
    return copy.deepcopy(BUILT[key])


P.build = cached_build
MADE, _ = P.build(P.validate(PLACE, sheet=False), project_prefix=PREFIX, get=R2.get)


def made_mask(part: str) -> np.ndarray:
    """What a fill makes of a part (`rig_frame_fill.made_of`): its made pixels but for its soft rim."""
    return F.made_of(MADE, part)


# The two quickest parts that hide enough to fill: the job guards run in seconds.
SMALL = sorted((n for n in MADE["images"] if made_mask(n).sum() >= F.MIN_MADE
                and not n.startswith("prop_")), key=lambda n: MADE["images"][n].shape[0] * MADE["images"][n].shape[1])
A, B = SMALL[0], SMALL[1]

# Nothing a patch fill does may reach a GPU.
GPU_CALLS: list[dict] = []
REAL_TRANSPORT = F.transport_for


def tripwire(target: dict):
    GPU_CALLS.append(dict(target))
    raise RuntimeError("a GPU was asked for")


F.transport_for = tripwire


def settle(timeout: float = DEADLINE) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        with F._LIVE_LOCK:
            if not F._LIVE:
                return True
        time.sleep(0.02)
    return False


def own_colours(img: np.ndarray, made: np.ndarray) -> set[int]:
    own = img[(img[..., 3] == 255) & ~made][:, :3].astype(np.int64)
    return set((own[:, 0] << 16 | own[:, 1] << 8 | own[:, 2]).tolist())


def copied_share(out: np.ndarray, img: np.ndarray, made: np.ndarray) -> float:
    keys = own_colours(img, made)
    m = out[made][:, :3].astype(np.int64)
    return float(np.mean([k in keys for k in (m[:, 0] << 16 | m[:, 1] << 8 | m[:, 2]).tolist()]))


def hatched() -> tuple[np.ndarray, np.ndarray]:
    """A drawn part with a hatched print (two flat colours in diagonal stripes) and a hole across it."""
    h, w = 160, 200
    yy, xx = np.mgrid[0:h, 0:w]
    rgb = np.where(((xx + yy) // 4 % 2 == 0)[..., None], np.array([40, 70, 160]), np.array([230, 200, 60]))
    a = np.zeros((h, w), np.uint8)
    cv2.ellipse(a, (w // 2, h // 2), (w // 2 - 4, h // 2 - 4), 0, 0, 360, 255, -1)
    img = np.dstack([rgb.astype(np.uint8), a])
    made = np.zeros((h, w), bool)
    made[60:100, 40:160] = True
    return img, made & (a == 255)


def hf(rgb: np.ndarray, where: np.ndarray) -> float:
    lum = rgb[..., :3].astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)
    return float(np.abs(lum - cv2.GaussianBlur(lum, (0, 0), 1.0))[where].mean())


# --- guards ------------------------------------------------------------------------------------


def g_fill() -> bool:
    img = MADE["images"][A]
    made = made_mask(A)
    out = patch.patch_fill(img[..., :3], made, img[..., 3] == 255)
    share = copied_share(np.dstack([out, img[..., 3]]), img, made)
    only = np.array_equal(out[~made], img[..., :3][~made])
    h_img, h_made = hatched()
    h_out = patch.patch_fill(h_img[..., :3], h_made, h_img[..., 3] == 255)
    core = cv2.erode(h_made.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    ring = cv2.dilate(h_made.astype(np.uint8), np.ones((21, 21), np.uint8)).astype(bool) & ~h_made & (h_img[..., 3] == 255)
    own_hf, patch_hf = hf(h_img, ring), hf(h_out, core)
    telea = P.cpu_fill(h_img[..., :3], ~h_made)
    try:
        patch.patch_fill(img[..., :3], made, np.zeros(made.shape, bool))
        refused = False
    except ValueError:
        refused = True
    return (check("the patch fill copies the part's own pixels into what it hides: no colour a smear "
                  "makes (≥ 95 % exact copies), and only the made pixels change", share >= 0.95 and only, share)
            & check("… a hatched print stays hatched (half its surroundings' fine detail or more) where "
                    "Telea smears it", patch_hf >= 0.5 * own_hf and hf(telea, core) < 0.25 * own_hf,
                    (round(own_hf, 2), round(patch_hf, 2), round(hf(telea, core), 2)))
            & check("… and a part with nothing of its own to copy from is refused", refused))


def slow_child() -> list[str]:
    return [sys.executable, "-c", "import time; time.sleep(8)"]


def crashing_child() -> list[str]:
    return [sys.executable, "-c", "raise SystemExit('boom: shift-map ran out of memory')"]


def garbage_child() -> list[str]:
    return [sys.executable, "-c", "import sys; open(sys.argv[2], 'w').write('not an npz')"]


def g_capped() -> bool:
    img = MADE["images"][A]
    made, opaque = made_mask(A), img[..., 3] == 255
    same = np.array_equal(patch.capped(img[..., :3], made, opaque, 60), patch.patch_fill(img[..., :3], made, opaque))
    seen = {}
    real = patch._command
    for name, cmd in (("slow", slow_child), ("crash", crashing_child), ("garbage", garbage_child)):
        patch._command = cmd
        t0 = time.time()
        try:
            patch.capped(img[..., :3], made, opaque, 1.0)
            seen[name] = ("answered", time.time() - t0)
        except patch.Failed as e:
            seen[name] = (str(e), time.time() - t0)
        finally:
            patch._command = real
    return (check("the fill run in a child process answers what it does in this one", same)
            & check("… a child that overruns its cap is stopped there and says so",
                    "longer than 1 s" in seen["slow"][0] and seen["slow"][1] < 4, seen["slow"])
            & check("… one that crashes or answers no picture fails, saying why",
                    "boom" in seen["crash"][0] and "no picture" in seen["garbage"][0], seen))


def started(parts: list[str], quality: str = "patch") -> tuple[str, str]:
    doc = F.start({**PLACE, "parts_to_redraw": parts, "seed": 3, "cutEtag": '"cut-1"', "quality": quality,
                   "runOn": "local"}, prefix=PREFIX, user="u-author", run=False)
    return doc["fill"], F.fill_root(PREFIX, JOB, doc["fill"])


def job_doc(fid: str) -> dict:
    return R2.doc(f"{F.fill_root(PREFIX, JOB, fid)}/fill.json")


def g_job() -> bool:
    install(CUT_FILES)
    GPU_CALLS.clear()
    fid, root = started([A, B])
    queued = job_doc(fid)
    F.adopt(PREFIX, JOB, fid)
    ran = settle()
    doc = job_doc(fid)
    kept, copied = True, True
    for n in (A, B):
        cpu, got = rgba(R2.get(f"{root}/{n}.cpu.png")), R2.get(f"{root}/{n}.gpu.png")
        if got is None:
            kept = copied = False
            continue
        after, made = rgba(got), made_mask(n)
        kept &= np.array_equal(after[..., 3], cpu[..., 3]) and np.array_equal(after[~made], cpu[~made])
        copied &= copied_share(after, cpu, made) >= 0.95
    real = patch.capped

    def fail_b(rgb, made, opaque, timeout):
        if made.sum() == made_mask(B).sum():
            raise patch.Failed("the patch fill took longer than 60 s")
        return real(rgb, made, opaque, timeout)

    patch.capped = fail_b
    try:
        fid2, _ = started([A, B])
        F.adopt(PREFIX, JOB, fid2)
        ran2 = settle()
    finally:
        patch.capped = real
    d2 = job_doc(fid2)
    return (check("a patch job fills each part on the CPU, no GPU asked for, and records no GPU time",
                  ran and doc["status"] == "done" and all(doc["parts"][n]["status"] == "done" for n in (A, B))
                  and not GPU_CALLS and queued["target"]["transport"] == "cpu"
                  and all(queued["parts"][n]["estSeconds"] == 0 for n in (A, B)), (doc["parts"], GPU_CALLS))
            & check("… its fill is the part's own pixels, put in the made pixels only: the frame's own "
                    "pixels and the silhouette are the canvas's", kept and copied)
            & check("… a part whose fill fails keeps its CPU fill and says so; the others are filled",
                    ran2 and d2["parts"][B]["status"] == "failed" and "CPU fill stays" in d2["parts"][B]["error"]
                    and d2["parts"][A]["status"] == "done" and d2["status"] == "done", d2["parts"]))


def g_turns() -> bool:
    install(CUT_FILES)
    gpu, _ = started([A], "standard")
    try:
        p1, _ = started([A])
        patch_ok = True
    except ValueError:
        patch_ok = False
    try:
        started([A])
        second = False
    except ValueError as e:
        second = "still running" in str(e)
    try:
        started([B], "standard")
        gpu_second = False
    except ValueError:
        gpu_second = True
    return check("a patch fill does not wait on a GPU redraw of the cut, nor that on it; a second of "
                 "either kind is refused while one runs", patch_ok and second and gpu_second,
                 (patch_ok, second, gpu_second))


def g_resume() -> bool:
    install(CUT_FILES)
    fid, root = started([A])
    key = f"{root}/fill.json"
    R2.put(key, json.dumps({**job_doc(fid), "status": "running"}).encode())
    got = F.view(PREFIX, JOB, fid)
    ran = settle()
    doc = job_doc(fid)
    return check("a patch job its container left is taken on when read, and finished",
                 got is not None and ran and doc["status"] == "done" and doc["parts"][A]["status"] == "done"
                 and R2.get(f"{root}/{A}.gpu.png") is not None, doc["parts"])


def g_take() -> bool:
    install(CUT_FILES)
    fid, root = started([A])
    F.adopt(PREFIX, JOB, fid)
    settle()
    after = rgba(R2.get(f"{root}/{A}.gpu.png"))
    v = P.validate({**request, "gpu": {A: fid}})
    made, _ = P.build(v, project_prefix=PREFIX, get=R2.get)
    taken = P.take_redraws(made, v, CUT_ROOT, R2.get)
    m = made_mask(A)
    return check("🦴 Create rig takes a patch fill into the sheet's part like a redraw, and reports it "
                 "as a patch fill", taken == {A: fid} and np.array_equal(made["images"][A][m, :3], after[m, :3])
                 and made["report"][A]["filled"] == "patch", made["report"][A])


def requirements_text() -> str:
    return (HERE / "requirements.txt").read_text(encoding="utf8")


def g_dependency() -> bool:
    lines = [ln.strip() for ln in requirements_text().splitlines() if ln.strip() and not ln.strip().startswith("#")]
    pinned = any(re.fullmatch(r"opencv-contrib-python-headless==\d+\.\d+\.\d+\.\d+", ln) for ln in lines)
    plain = any(re.match(r"opencv-python(-headless)?\b", ln) for ln in lines)
    try:
        from importlib import metadata
        installed = {d.metadata["Name"].lower() for d in metadata.distributions()}
    except Exception:  # noqa: BLE001 — an unreadable environment counts as wrong
        installed = set()
    return check("OpenCV is the contrib build, pinned, its shift-map there, and never beside the plain "
                 "build (both install cv2)", pinned and not plain and hasattr(cv2, "xphoto")
                 and hasattr(cv2.xphoto, "INPAINT_SHIFTMAP") and "opencv-python-headless" not in installed
                 and "opencv-python" not in installed, (pinned, plain))


GUARDS = {"fill": g_fill, "capped": g_capped, "job": g_job, "turns": g_turns, "resume": g_resume,
          "take": g_take, "dependency": g_dependency}
t0 = time.time()
for g in GUARDS.values():
    g()
print(f"     guards ran in {time.time() - t0:.1f} s")


# --- mutants: each must turn its guard red -------------------------------------------------------


def patched(obj, name, value):
    real = getattr(obj, name)
    setattr(obj, name, value)
    return lambda: setattr(obj, name, real)


real_fill, real_capped, real_running = patch.patch_fill, patch.capped, F.running_fill


def telea(rgb, made, opaque):
    if not (opaque & ~made).any():
        raise ValueError("nothing")
    return P.cpu_fill(rgb, ~made)


def blurred(rgb, made, opaque):
    return cv2.GaussianBlur(real_fill(rgb, made, opaque), (5, 5), 0)


def uncapped(rgb, made, opaque, timeout):
    return real_capped(rgb, made, opaque, 3600)


def raising(key, root, part):
    raise patch.Failed("unhandled")


def kindless(prefix, job, *, patch=False):
    return real_running(prefix, job)


HERE_MODULE = sys.modules[__name__]

MUTANTS = [
    ("fill", "the CPU smear (Telea) in place of the patch fill", lambda: patched(patch, "patch_fill", telea)),
    ("fill", "the fill blurred over the whole canvas", lambda: patched(patch, "patch_fill", blurred)),
    ("capped", "no time cap", lambda: patched(patch, "capped", uncapped)),
    ("job", "a failed fill not caught: the job stops", lambda: patched(F, "_patch_part", raising)),
    ("job", "a patch job sent to a GPU", lambda: patched(F, "_patch_part", lambda key, root, part: tripwire({}))),
    ("turns", "one redraw of a cut at a time, whatever its kind", lambda: patched(F, "running_fill", kindless)),
    ("resume", "a left patch job never taken on", lambda: patched(F, "_patch_part", lambda key, root, part: None)),
    ("take", "a patch fill reported as a GPU redraw", lambda: patched(P, "fill_quality", lambda get, at: "standard")),
    ("dependency", "the plain OpenCV build",
     lambda: patched(HERE_MODULE, "requirements_text", lambda: "opencv-python-headless>=5.1,<6\n")),
]

print("\nmutants: each must turn its guard red")
t0 = time.time()
for guard, what, plant in MUTANTS:
    undo = plant()
    QUIET[0] = True
    try:
        red = not GUARDS[guard]()
    except Exception:  # noqa: BLE001 — a mutant that breaks the guard is caught too
        red = True
    finally:
        settle(5.0)
        QUIET[0] = False
        undo()
    check(f"mutant caught by {guard}: {what}", red)
print(f"     mutants ran in {time.time() - t0:.1f} s")

print(f"\n{len(FAILED)} failed" if FAILED else "\nall passed", flush=True)
os._exit(1 if FAILED else 0)
