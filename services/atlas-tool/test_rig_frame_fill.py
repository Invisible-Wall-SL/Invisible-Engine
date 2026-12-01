"""Frame to rig F3: the GPU redraw (`rig_frame_fill.py`) and taking it per part (`rig_frame_parts`).

Run:  py test_rig_frame_fill.py   (from services/atlas-tool, PYTHONPATH=../_shared:.)

No GPU, no R2, no RunPod. A fake ComfyUI and a fake RunPod endpoint answer on localhost; their
"model" paints the masked area one colour (PAINT), so what the job takes from it can be told from
what it keeps. R2 is a dict with real preconditions (the lease reads it too). The cut is the F2 gate's
fixture (`fixtures/rig_from_frame/parts/`). Asserted:

- graph: one masked pass is ComfyUI core nodes only, every link resolves, the model files are the T6
  variant blueprint's (one transfer serves both), its sampler settings are T6's, the noise mask is
  the part's mask and the edit node is shown the part; the made pixels are noised 0.65 of the way
  (the real runs: drawn from nothing at 1.0, a limb's joint end came back grey or white);
- inputs: the canvases are the parts job's own; what is redrawn is a part's made pixels; the model
  is shown the part alone (white round it, what it covers as the CPU filled it, its own pixels as
  drawn), its long side 1024 and a multiple of 16; a prop and a part that hides too little keep the
  CPU fill and say why; fill.json names no address and no secret;
- http: each part's pass runs once on a ComfyUI over HTTP, under the fill's own names; the redraw
  goes into the made pixels only — the frame's own pixels and the silhouette are the canvas's; the
  job ends `done`, its boot pointer gone;
- models: a model a pod installed in a subfolder is named with it; a missing edit node or model fails
  every part before anything is submitted, saying which, and never naming the ComfyUI's address;
- fallback: a pass ComfyUI fails, one that never ends (interrupted, that prompt only, and dequeued at
  the timeout, though ComfyUI answers both with no JSON) and one ComfyUI will not take each fail that
  part alone, which keeps its CPU fill; the others are redrawn;
- resume: a job its container left is taken on when read: a pass in flight is collected, never
  submitted again; one the target lost is cancelled there and submitted again once, and failed when
  lost twice; a job another container holds is left alone; the boot sweep finds a job by its pointer;
- race: a pass that finishes between the queue read and the history read is collected, not lost;
- inflight: a pass in flight is collected at once, not after another job's turn on the GPU;
- outage: a target that does not answer for a moment when its models are looked up is asked again;
  one that stays down fails the parts not yet sent, never the one in flight;
- unrecorded: a pass whose submission could not be recorded is awaited all the same;
- expired: a job nobody ran for the window is closed when read (its pass cancelled, its pointer
  gone), so it never holds 🎨 off; deferred: one the old container held at boot is taken on once its
  lease is gone;
- serverless: on RunPod the job body carries the graph and both images by the graph's names; a
  finished job's picture and billed time are kept; a failed job fails its part; a job RunPod 404s for
  a moment is read again, one it stops knowing is cancelled before it is sent again;
- take: a redraw taken goes into the sheet's part (its made pixels only) and the sheet's stamp; one
  made on another canvas (a re-cut, a moved joint), one whose made pixels a touch-up changed, or one
  gone keeps the CPU fill and says why; rounding alone does not make it stale, and a sliver made only
  now keeps the CPU fill;
- target: ⚙ Run generation on picks RunPod or HTTP; an HTTP job goes to the author's own ComfyUI when
  they have one, with their token and never the shared one;
- refused: a cut with nothing to redraw, a part not made from it, none named, a bad seed, a bad
  placement, and a second redraw of a cut while one runs;
- a mutant planted per guard turns it red. Each guard runs its jobs under a deadline, so a mutant
  that hangs a job turns it red too instead of hanging the suite.

ASCII-only labels would be kinder to a cp1252 console: run with PYTHONIOENCODING=utf-8 there.
"""
from __future__ import annotations

import base64
import copy
import io
import json
import os
import re
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import cv2
import numpy as np
from PIL import Image

import batch_atlas
import rig_frame_fill as F
import rig_frame_parts as P
import storage
from iw_common import comfy, lease
from iw_common import storage as shared_storage

FAILED: list[str] = []
QUIET = [False]
HERE = Path(__file__).resolve().parent
FIX = HERE / "fixtures" / "rig_from_frame"
PARTS = FIX / "parts"
PREFIX = "acme/game1"
PAINT = (20, 200, 40)
# What a hidden area shows the model (inpaint.py's grey, the proof's).
GREY = 128
DEADLINE = 3.0


def check(label: str, cond, detail: str = "") -> bool:
    if not QUIET[0]:
        print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + str(detail)}")
        if not cond:
            FAILED.append(label)
    return bool(cond)


def png(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(a).save(buf, "PNG")
    return buf.getvalue()


def rgba(blob: bytes) -> np.ndarray:
    return np.array(Image.open(io.BytesIO(blob)).convert("RGBA"))


# --- R2 as a dict with real preconditions (the lease reads it too) ------------------------------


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


# --- the fixture cut ---------------------------------------------------------------------------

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
CUT = json.loads(CUT_FILES[f"{CUT_ROOT}/cut.json"])
install(CUT_FILES)
REAL_BUILD = P.build
BUILT: dict = {}


def cached_build(v: dict, *, project_prefix: str, get) -> tuple[dict, dict]:
    """The fixture's canvases are seconds of CPU: each placement is made once, every job on it gets
    a copy. `g_inputs` runs the real build."""
    key = json.dumps([v["job"], v["scale"], v["origin"], v["matrices"], v["order"], v["merge"],
                      v["sources"]], sort_keys=True)
    if key not in BUILT:
        BUILT[key] = REAL_BUILD(v, project_prefix=project_prefix, get=get)
    return copy.deepcopy(BUILT[key])


P.build = cached_build
MADE, _ = P.build(P.validate(PLACE, sheet=False), project_prefix=PREFIX, get=R2.get)


def made_mask(part: str) -> np.ndarray:
    return (MADE["images"][part][..., 3] > 0) & ~MADE["known"][part]


# --- the fake ComfyUI and RunPod ---------------------------------------------------------------

CORE = {"LoadImage", "ImageToMask", "UNETLoader", "CLIPLoader", "VAELoader", F.EDIT_NODE, "VAEEncode",
        "SetLatentNoiseMask", "ModelSamplingAuraFlow", "CFGNorm", "KSampler", "VAEDecode", "SaveImage"}


def paint(image: bytes, mask: bytes) -> bytes:
    """The fake model: the masked area painted PAINT, the rest as it was."""
    img = np.array(Image.open(io.BytesIO(image)).convert("RGB"))
    m = np.array(Image.open(io.BytesIO(mask)).convert("L")) > 127
    img[m] = PAINT
    return png(img)


def graph_problem(g: dict, have: set[str]) -> str:
    for nid, node in g.items():
        if node.get("class_type") not in CORE:
            return f"{nid}: {node.get('class_type')} is not a core node"
        for v in node["inputs"].values():
            if isinstance(v, list) and (len(v) != 2 or v[0] not in g):
                return f"{nid}: a link to {v}"
        if node["class_type"] == "LoadImage" and node["inputs"]["image"] not in have:
            return f"{nid}: no image {node['inputs']['image']}"
    return ""


class Fake:
    """A ComfyUI (/object_info, /upload/image, /prompt, /history, /queue, /view, /interrupt) and a
    RunPod endpoint (/v2/<id>/run, /status, /cancel). `modes` per SaveImage prefix substring:
    "fail" (an execution error), "hang" (never ends), "reject" (/prompt answers 500), "forget"
    (taken, then never known again), "race" (it finishes as a history read finds it not finished:
    that read and the queue after it both miss it), "flaky404" (RunPod 404s it twice, then answers).
    `info_fail`: how many /object_info reads answer 503."""

    def __init__(self) -> None:
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _json(self, code: int, body) -> None:
                data = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _empty(self) -> None:
                self.send_response(200)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def _body(self) -> bytes:
                return self.rfile.read(int(self.headers.get("Content-Length") or 0))

            def do_GET(self):
                fake.headers.append(dict(self.headers))
                if fake.down:
                    return self._json(503, {})
                u = urlparse(self.path)
                if u.path.startswith("/object_info/"):
                    if fake.info_fail:
                        fake.info_fail -= 1
                        return self._json(503, {})
                    return self._json(200, fake.object_info(u.path.rsplit("/", 1)[-1]))
                if u.path.startswith("/history/"):
                    return self._json(200, fake.history(u.path.rsplit("/", 1)[-1]))
                if u.path == "/queue":
                    return self._json(200, fake.queue())
                if u.path == "/view":
                    name = parse_qs(u.query)["filename"][0]
                    data = fake.outputs[name]
                    self.send_response(200)
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                m = re.match(r"^/v2/([^/]+)/status/(.+)$", u.path)
                if m:
                    return fake.runpod_status(self, m.group(2))
                self._json(404, {})

            def do_POST(self):
                fake.headers.append(dict(self.headers))
                body = self._body()
                if fake.down:
                    return self._json(503, {})
                u = urlparse(self.path)
                if u.path == "/upload/image":
                    name, data = fake.multipart(body, self.headers["Content-Type"])
                    fake.uploads[name] = data
                    return self._json(200, {"name": name, "subfolder": "", "type": "input"})
                if u.path == "/prompt":
                    return fake.prompt(self, json.loads(body)["prompt"])
                # ComfyUI answers these two with an empty 200, no JSON.
                if u.path == "/queue":
                    fake.cancelled.extend(json.loads(body).get("delete") or [])
                    return self._empty()
                if u.path == "/interrupt":
                    fake.interrupts.append(json.loads(body or b"{}"))
                    return self._empty()
                m = re.match(r"^/v2/([^/]+)/(run|cancel/.+)$", u.path)
                if m and m.group(2) == "run":
                    return fake.runpod_run(self, json.loads(body))
                if m:
                    fake.cancelled.append(m.group(2).split("/", 1)[1])
                    return self._json(200, {})
                self._json(404, {})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.reset()

    def reset(self, *, modes: dict | None = None, missing: tuple = (), subfolder: bool = False,
              polls: int = 1) -> None:
        self.modes = dict(modes or {})
        self.missing = set(missing)
        self.subfolder = subfolder
        self.polls = polls
        self.uploads: dict[str, bytes] = {}
        self.prompts: dict[str, dict] = {}
        self.outputs: dict[str, bytes] = {}
        self.runs: dict[str, dict] = {}
        self.cancelled: list[str] = []
        self.headers: list[dict] = []
        self.submitted: list[dict] = []
        self.interrupts: list[dict] = []
        self.down = False
        self.info_fail = 0
        self.n = 0

    def mode_of(self, g: dict) -> str:
        prefix = g["save"]["inputs"]["filename_prefix"] if "save" in g else ""
        return next((m for k, m in self.modes.items() if k in prefix), "")

    def object_info(self, node: str) -> dict:
        if node in self.missing:
            return {}
        fields = {f: n for (cls, f), n in F.MODELS.items() if cls == node}
        if node == F.EDIT_NODE:
            return {node: {"input": {"required": {"prompt": ["STRING", {}]}}}}
        if not fields:
            return {}
        sub = "qwen-image-edit/" if self.subfolder else ""
        return {node: {"input": {"required": {
            f: [["other.safetensors", *([] if n in self.missing else [sub + n])], {}]
            for f, n in fields.items()}}}}

    @staticmethod
    def multipart(body: bytes, ctype: str) -> tuple[str, bytes]:
        boundary = ctype.split("boundary=", 1)[1].encode()
        for part in body.split(b"--" + boundary):
            head, _, data = part.partition(b"\r\n\r\n")
            m = re.search(rb'name="image"; filename="([^"]+)"', head)
            if m:
                return m.group(1).decode(), data[:-2] if data.endswith(b"\r\n") else data
        raise ValueError("no image part")

    def result(self, g: dict, images: dict) -> bytes:
        return paint(images[g["load"]["inputs"]["image"]], images[g["mask_img"]["inputs"]["image"]])

    def prompt(self, h, g: dict) -> None:
        mode = self.mode_of(g)
        bad = graph_problem(g, set(self.uploads))
        if bad or mode == "reject":
            return h._json(400 if bad else 500, {"error": {"type": "invalid_prompt", "message": bad or "no"}})
        self.n += 1
        pid = f"p{self.n}"
        self.submitted.append(copy.deepcopy(g))
        self.prompts[pid] = {"g": g, "mode": mode, "seen": 0, "images": dict(self.uploads)}
        h._json(200, {"prompt_id": pid, "number": self.n})

    def history(self, pid: str) -> dict:
        p = self.prompts.get(pid)
        if not p or p["mode"] in ("hang", "forget"):
            return {}
        p["seen"] += 1
        if p["seen"] <= self.polls:
            return {}
        if p["mode"] == "race" and not p.get("flipped"):
            p["flipped"] = True
            return {}
        if p["mode"] == "fail":
            return {pid: {"status": {"status_str": "error", "completed": False, "messages": [
                ["execution_error", {"node_type": "KSampler", "node_id": "sample",
                                     "exception_type": "torch.OutOfMemoryError",
                                     "exception_message": "CUDA out of memory"}]]}, "outputs": {}}}
        name = f"{p['g']['save']['inputs']['filename_prefix']}_00001_.png"
        self.outputs[name] = self.result(p["g"], p["images"])
        return {pid: {"status": {"status_str": "success", "completed": True, "messages": []},
                      "outputs": {"save": {"images": [{"filename": name, "subfolder": "", "type": "output"}]}}}}

    def queue(self) -> dict:
        running = [[0, pid, {}, {}, []] for pid, p in self.prompts.items()
                   if p["mode"] == "hang" or (p["mode"] not in ("forget",) and not p.get("flipped")
                                              and (p["seen"] <= self.polls or p["mode"] == "race"))]
        return {"queue_running": running[:1], "queue_pending": running[1:]}

    def runpod_run(self, h, job: dict) -> None:
        g = job["input"]["workflow"]
        images = {im["name"]: base64.b64decode(im["image"]) for im in job["input"].get("images") or []}
        self.n += 1
        jid = f"rp{self.n}"
        self.submitted.append(copy.deepcopy(job))
        self.runs[jid] = {"g": g, "images": images, "mode": self.mode_of(g), "seen": 0}
        h._json(200, {"id": jid, "status": "IN_QUEUE"})

    def runpod_status(self, h, jid: str) -> None:
        r = self.runs.get(jid)
        if not r or r["mode"] == "forget":
            return h._json(404, {"error": "not found"})
        if r["mode"] == "flaky404" and r.get("missed", 0) < 2:
            r["missed"] = r.get("missed", 0) + 1
            return h._json(404, {"error": "not found"})
        r["seen"] += 1
        if r["seen"] <= self.polls:
            return h._json(200, {"id": jid, "status": "IN_PROGRESS"})
        if r["mode"] == "fail":
            return h._json(200, {"id": jid, "status": "FAILED", "error": "worker: CUDA out of memory",
                                 "executionTime": 2000, "delayTime": 500})
        if graph_problem(r["g"], set(r["images"])):
            return h._json(200, {"id": jid, "status": "COMPLETED", "executionTime": 100,
                                 "output": {"error": graph_problem(r["g"], set(r["images"]))}})
        name = f"{r['g']['save']['inputs']['filename_prefix']}_00001_.png"
        out = base64.b64encode(self.result(r["g"], r["images"])).decode()
        h._json(200, {"id": jid, "status": "COMPLETED", "executionTime": 5000, "delayTime": 1000,
                      "output": {"images": [{"filename": name, "image": out}]}})


FAKE = Fake()
SHARED = {"CF_ACCESS_CLIENT_ID": "shared-id-not-real", "CF_ACCESS_CLIENT_SECRET": "shared-secret-not-real"}
os.environ.update(SHARED)
os.environ["COMFY_URL"] = FAKE.base
os.environ["RUNPOD_API_KEY"] = "test-runpod-key-not-real"
os.environ["RUNPOD_ENDPOINT_ID"] = "ep-test"
batch_atlas._runpod_endpoint_base = lambda endpoint: f"{FAKE.base}/v2/{endpoint}"

STOP = threading.Event()


class Stopped(Exception):
    pass


def fast_sleep(s: float) -> None:
    if STOP.is_set():
        raise Stopped()
    time.sleep(0.005)


F._sleep = fast_sleep
F.POLL_FIRST = F.POLL_MAX = 0.005


def settle(timeout: float = DEADLINE) -> bool:
    """Every job of this process ended (or, past the deadline, stopped: a hung mutant is red)."""
    end = time.time() + timeout
    while time.time() < end:
        with F._LIVE_LOCK:
            if not F._LIVE:
                return True
        time.sleep(0.01)
    STOP.set()
    FAKE.down = True
    end = time.time() + 5
    while time.time() < end:
        with F._LIVE_LOCK:
            if not F._LIVE:
                break
        time.sleep(0.01)
    STOP.clear()
    FAKE.down = False
    return False


def started(parts: list[str], *, run_on: str = "local", seed: int = 7) -> tuple[str, str]:
    """A job queued on the fixture cut (nothing run yet): its id and folder."""
    install(CUT_FILES)
    doc = F.start({**PLACE, "parts_to_redraw": parts, "seed": seed, "cutEtag": '"cut-1"'},
                  prefix=PREFIX, user="u-author", run_on=run_on, run=False)
    return doc["fill"], F.fill_root(PREFIX, JOB, doc["fill"])


def run_job(fid: str) -> bool:
    F.adopt(PREFIX, JOB, fid)
    return settle()


def job_doc(fid: str) -> dict:
    return R2.doc(f"{F.fill_root(PREFIX, JOB, fid)}/fill.json")


# Two parts that hide plenty, picked off the fixture.
BIG = sorted((n for n in MADE["images"] if made_mask(n).sum() >= F.MIN_MADE),
             key=lambda n: -int(made_mask(n).sum()))
A, B = BIG[0], BIG[1]


# --- guards ------------------------------------------------------------------------------------


def g_graph() -> bool:
    g = F.graph("a.png", "a_mask.png", F.prompt_for("torso"), 5, F.Serverless().models(), "ftr_x")
    t6 = json.loads((HERE / "blueprints_src" / "qwen_bust_face_variant" / "blueprint.json").read_text("utf8"))
    t6_models = {m["field"]: m["filename"] for m in t6["models"]}
    wf = json.loads((HERE / "blueprints_src" / "qwen_bust_face_variant" / "workflow.json").read_text("utf8"))
    ks = next(n["inputs"] for n in wf.values() if n["class_type"] == "KSampler")
    shift = next(n["inputs"]["shift"] for n in wf.values() if n["class_type"] == "ModelSamplingAuraFlow")
    norm = next(n["inputs"]["strength"] for n in wf.values() if n["class_type"] == "CFGNorm")
    s = g["sample"]["inputs"]
    noise = g[s["latent_image"][0]]
    masked = (noise["class_type"] == "SetLatentNoiseMask" and g[noise["inputs"]["mask"][0]]["class_type"]
              == "ImageToMask" and g[g[noise["inputs"]["mask"][0]]["inputs"]["image"][0]]["inputs"]["image"]
              == "a_mask.png" and g[noise["inputs"]["samples"][0]]["inputs"]["pixels"][0] == "load")
    shown = (g[s["positive"][0]]["class_type"] == F.EDIT_NODE
             and g[g[s["positive"][0]]["inputs"]["image1"][0]]["inputs"]["image"] == "a.png")
    return (check("one pass is ComfyUI core nodes only, every link resolving",
                  not graph_problem(g, {"a.png", "a_mask.png"}), graph_problem(g, {"a.png", "a_mask.png"}))
            & check("its model files are the T6 variant blueprint's", {f: n for (_c, f), n in F.MODELS.items()}
                    == {f: t6_models[f] for f in ("unet_name", "clip_name", "vae_name")}, F.MODELS)
            & check("its sampler settings are T6's (20 steps, CFG 2.5, CFGNorm 1, shift 3, euler simple)",
                    all(s[k] == ks[k] for k in ("steps", "cfg", "sampler_name", "scheduler"))
                    and g["shift"]["inputs"]["shift"] == shift and g["norm"]["inputs"]["strength"] == norm,
                    s)
            & check("the made pixels are noised 0.65 of the way: the CPU fill is repainted, not replaced "
                    "(the real runs: a grey hole at 1.0 came back grey or white)",
                    s["denoise"] == 0.65 and "smeared" in F.prompt_for("torso"), s["denoise"])
            & check("the latent's noise mask is the part's mask, and the edit node is shown the part",
                    masked and shown)
            & check("a part's instruction names it and keeps everything else", "upper arm" in
                    F.prompt_for("upper_arm_l") and "Do not draw arms" in F.prompt_for("torso")
                    and F.KEEP in F.prompt_for("neck") and F.KEEP in F.prompt_for("tail")))


def g_inputs() -> bool:
    install(CUT_FILES)
    P.build = REAL_BUILD
    try:
        doc = F.start({**PLACE, "seed": 3, "cutEtag": '"cut-1"'}, prefix=PREFIX, user="u-author",
                      run_on="local", run=False)
    finally:
        P.build = cached_build
    root = F.fill_root(PREFIX, JOB, doc["fill"])
    props = {p["name"] for p in CUT.get("props") or [] if p.get("take", True)}
    want = {n for n in MADE["images"] if n not in props and made_mask(n).sum() >= F.MIN_MADE}
    queued = set(doc["parts"])
    told = all(n in doc["skipped"] for n in MADE["images"] if n not in queued) and all(
        "prop" in doc["skipped"][p] for p in props if p in doc["skipped"])
    same, mask_ok, sized = True, True, True
    seen: dict[str, tuple] = {}
    for n in queued:
        cpu, m = rgba(R2.get(f"{root}/{n}.cpu.png")), R2.get(f"{root}/{n}.mask.png")
        same &= np.array_equal(cpu, MADE["images"][n])
        mask_ok &= np.array_equal(np.array(Image.open(io.BytesIO(m))) > 127, made_mask(n))
        im = np.array(Image.open(io.BytesIO(R2.get(f"{root}/{n}.in.png"))).convert("RGB")).astype(np.int16)
        h, w = cpu.shape[:2]
        sized &= max(im.shape[:2]) == F.LONG_SIDE and im.shape[0] % 16 == 0 and im.shape[1] % 16 == 0
        back = np.array(Image.fromarray(im.astype(np.uint8)).resize((w, h), Image.NEAREST)).astype(np.int16)
        inner = np.ones((3, 3), np.uint8)

        def core(mask):
            return cv2.erode(mask.astype(np.uint8), inner, iterations=3).astype(bool)

        made, outside = core(made_mask(n)), core(cpu[..., 3] == 0)
        own = core(MADE["known"][n] & (cpu[..., 3] == 255))

        def off(where, want):
            return round(float(np.abs(back[where] - want).mean()), 2) if where.any() else 0.0

        seen[n] = (int(made.sum()), off(made, cpu[..., :3][made]), off(outside, 255),
                   off(own, cpu[..., :3][own]))
    alone = (any(s[0] for s in seen.values())
             and all(s[1] < 8 and s[2] < 3 and s[3] < 8 for s in seen.values()))
    secret = json.dumps(doc["target"])
    return (check("every part that hides enough is queued; a prop and a part hiding too little keep "
                  "the CPU fill and say why", queued == want and told, (sorted(queued), doc["skipped"]))
            & check("the canvases are the parts job's own, and what is redrawn is their made pixels",
                    same and mask_ok)
            & check("the model is shown the part alone: white round it, what it covers as the CPU "
                    "filled it, its own pixels as drawn", alone, seen)
            & check("… its long side 1024, each side a multiple of 16", sized)
            & check("fill.json says where it runs, and names no address and no secret",
                    doc["target"] == {"transport": "http", "runOn": "local", "user": "u-author"}
                    and "http" not in secret.replace('"http"', "") and "secret" not in secret))


def g_http() -> bool:
    FAKE.reset()
    fid, root = started([A, B])
    ran = run_job(fid)
    doc = job_doc(fid)
    done = all(doc["parts"][n]["status"] == "done" for n in (A, B)) and doc["status"] == "done"
    once = len(FAKE.submitted) == 2 and all(k.startswith(f"ftr_{fid}_") for k in FAKE.uploads)
    kept = True
    for n in (A, B):
        cpu = rgba(R2.get(f"{root}/{n}.cpu.png"))
        after = rgba(R2.get(f"{root}/{n}.gpu.png")) if R2.get(f"{root}/{n}.gpu.png") else None
        if after is None:
            kept = False
            continue
        made = made_mask(n)
        kept &= (np.array_equal(after[..., 3], cpu[..., 3])
                 and np.array_equal(after[~made], cpu[~made])
                 and float(np.abs(after[made][:, :3].astype(np.int16) - PAINT).max()) <= 2)
    gone = R2.get(F._pointer(PREFIX, fid)) is None
    return (check("each part's pass runs once on a ComfyUI over HTTP, under the fill's own names",
                  ran and done and once, (ran, {n: doc["parts"][n].get("error") for n in (A, B)}))
            & check("the redraw goes into the made pixels only: the frame's own pixels and the silhouette "
                    "are the canvas's", kept)
            & check("the job ends done, its boot pointer gone, each pass timed",
                    gone and all("seconds" in doc["parts"][n] for n in (A, B))))


def g_models() -> bool:
    FAKE.reset(subfolder=True)
    fid, _ = started([A])
    run_job(fid)
    sub = (job_doc(fid)["parts"][A]["status"] == "done" and FAKE.submitted
           and FAKE.submitted[0]["unet"]["inputs"]["unet_name"]
           == "qwen-image-edit/qwen_image_edit_2509_fp8_e4m3fn.safetensors")
    FAKE.reset(missing=(F.EDIT_NODE,))
    fid, _ = started([A, B])
    run_job(fid)
    d1 = job_doc(fid)
    no_node = (all(d1["parts"][n]["status"] == "failed" and F.EDIT_NODE in d1["parts"][n]["error"]
                   for n in (A, B)) and not FAKE.submitted)
    FAKE.reset(missing=("qwen_image_vae.safetensors",))
    fid, _ = started([A])
    run_job(fid)
    d2 = job_doc(fid)
    no_vae = d2["parts"][A]["status"] == "failed" and "qwen_image_vae" in d2["parts"][A]["error"] and not FAKE.submitted
    addressless = FAKE.base not in json.dumps(d1) and "127.0.0.1" not in json.dumps(d2)
    return (check("a model a pod installed in a subfolder is named with it", sub)
            & check("a missing edit node or model fails every part before anything is submitted, saying "
                    "which", no_node and no_vae, (d1["parts"], d2["parts"]))
            & check("… and the ComfyUI's address is in none of it (an author's tunnel URL is their key)",
                    addressless))


def g_fallback() -> bool:
    real = F.PART_TIMEOUT_SECONDS
    F.PART_TIMEOUT_SECONDS = 0.4
    try:
        FAKE.reset(modes={A: "fail"})
        fid, _ = started([A, B])
        run_job(fid)
        d = job_doc(fid)
        failed = (d["parts"][A]["status"] == "failed" and "KSampler" in d["parts"][A]["error"]
                  and "out of memory" in d["parts"][A]["error"] and d["parts"][B]["status"] == "done")
        FAKE.reset(modes={A: "hang"})
        fid, root = started([A])
        ran = run_job(fid)
        d = job_doc(fid)
        timed = (ran and d["parts"][A]["status"] == "failed" and "timed out" in d["parts"][A]["error"]
                 and d["parts"][A]["ref"]["promptId"] in FAKE.cancelled
                 and FAKE.interrupts == [{"prompt_id": d["parts"][A]["ref"]["promptId"]}]
                 and R2.get(f"{root}/{A}.gpu.png") is None)
        FAKE.reset(modes={A: "reject"})
        fid, _ = started([A])
        run_job(fid)
        d = job_doc(fid)
        rejected = d["parts"][A]["status"] == "failed" and "not submitted" in d["parts"][A]["error"]
    finally:
        F.PART_TIMEOUT_SECONDS = real
    return (check("a pass ComfyUI fails fails that part alone, saying why; the others are redrawn", failed)
            & check("a pass that never ends is interrupted (that prompt only) and dequeued at the timeout, "
                    "though ComfyUI answers both with no JSON, and fails its part", timed,
                    (FAKE.interrupts, FAKE.cancelled))
            & check("a pass ComfyUI will not take fails its part", rejected))


def put_doc(fid: str, mutate) -> None:
    key = f"{F.fill_root(PREFIX, JOB, fid)}/fill.json"
    R2.put(key, json.dumps(mutate(R2.doc(key))).encode())


def g_resume() -> bool:
    real_grace, real_recheck = F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS
    F.LOST_GRACE_SECONDS = F.LOST_RECHECK_SECONDS = 0.0
    try:
        # A pass in flight when its container went: submitted, finished meanwhile.
        FAKE.reset()
        fid, root = started([A, B])
        http = F.transport_for({"transport": "http", "user": ""})
        prefix = f"ftr_{fid}_{A}"
        g = F.graph(f"{prefix}.png", f"{prefix}_mask.png", F.prompt_for(A), 1, http.models(), prefix)
        ref = http.submit(g, {f"{prefix}.png": R2.get(f"{root}/{A}.in.png"),
                              f"{prefix}_mask.png": png(F.model_mask(made_mask(A)).astype(np.uint8))})
        put_doc(fid, lambda d: {**d, "status": "running", "parts": {**d["parts"], A: {
            **d["parts"][A], "status": "submitted", "ref": {**ref, "prefix": prefix},
            "submittedAt": time.time(), "attempts": 1}}})
        F.view(PREFIX, JOB, fid)
        settle()
        d = job_doc(fid)
        collected = (d["parts"][A]["status"] == "done" and d["parts"][B]["status"] == "done"
                     and len(FAKE.submitted) == 2 and d["parts"][A]["attempts"] == 1)
        # One the target lost: submitted again once; lost again: failed.
        FAKE.reset()
        fid, _ = started([A])
        put_doc(fid, lambda d: {**d, "parts": {A: {**d["parts"][A], "status": "submitted",
                                                   "ref": {"promptId": "p-gone", "prefix": "x"},
                                                   "submittedAt": time.time() - 120, "attempts": 1}}})
        F.view(PREFIX, JOB, fid)
        settle()
        again = (job_doc(fid)["parts"][A]["status"] == "done" and job_doc(fid)["parts"][A]["attempts"] == 2
                 and "p-gone" in FAKE.cancelled)
        FAKE.reset(modes={A: "forget"})
        fid, _ = started([A])
        F.view(PREFIX, JOB, fid)
        ran = settle()
        twice = ran and job_doc(fid)["parts"][A]["status"] == "failed" and len(FAKE.submitted) == 2
        # Held by another container: left alone.
        FAKE.reset()
        fid, _ = started([A])
        other = lease.LeaseHolder("atlas-tool", "another-container")
        lease.acquire(lease.LeaseKey(F.LEASE_TOOL, "acme", "game1", fid), other)
        F.view(PREFIX, JOB, fid)
        settle()
        held = job_doc(fid)["parts"][A]["status"] == "queued" and not FAKE.submitted
        # The boot sweep: found by its pointer.
        FAKE.reset()
        fid, _ = started([A])
        swept = F.resume_orphans() == [fid]
        settle()
        swept &= job_doc(fid)["status"] == "done"
    finally:
        F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = real_grace, real_recheck
    return (check("a job read with nobody running it is taken on: the pass in flight is collected, "
                  "never submitted again", collected)
            & check("a pass the target lost is cancelled there and submitted again once", again)
            & check("… and fails when lost twice", twice)
            & check("a job another container holds is left alone", held)
            & check("the boot sweep finds an unfinished job by its pointer", swept))


def submit_by_hand(fid: str, root: str, part: str, *, at: float | None = None) -> str:
    """Part `part` of job `fid` submitted as a container would have before it went: its prompt id."""
    http = F.transport_for({"transport": "http", "user": ""})
    prefix = f"ftr_{fid}_{part}"
    g = F.graph(f"{prefix}.png", f"{prefix}_mask.png", F.prompt_for(part), 1, http.models(), prefix)
    ref = http.submit(g, {f"{prefix}.png": R2.get(f"{root}/{part}.in.png"),
                          f"{prefix}_mask.png": png(F.model_mask(made_mask(part)).astype(np.uint8))})
    when = time.time() if at is None else at
    put_doc(fid, lambda d: {**d, "status": "running", "parts": {**d["parts"], part: {
        **d["parts"][part], "status": "submitted", "ref": {**ref, "prefix": prefix},
        "submittedAt": when, "attempts": 1}}})
    return ref["promptId"]


def g_race() -> bool:
    real = F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS
    F.LOST_GRACE_SECONDS = F.LOST_RECHECK_SECONDS = 0.0
    try:
        FAKE.reset(modes={A: "race"})
        fid, _ = started([A])
        run_job(fid)
        d = job_doc(fid)
    finally:
        F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = real
    return check("a pass that finishes between two reads is collected, not taken for lost and paid "
                 "for again", d["parts"][A]["status"] == "done" and len(FAKE.submitted) == 1,
                 (d["parts"][A].get("status"), len(FAKE.submitted)))


def g_inflight() -> bool:
    FAKE.reset()
    fid, root = started([A, B])
    submit_by_hand(fid, root, A)
    F._GPU.acquire()
    try:
        F.view(PREFIX, JOB, fid)
        end = time.time() + 2
        while time.time() < end and job_doc(fid)["parts"][A]["status"] != "done":
            time.sleep(0.02)
        d = job_doc(fid)
        first = d["parts"][A]["status"] == "done" and d["parts"][B]["status"] == "queued"
    finally:
        F._GPU.release()
    settle()
    return check("a pass in flight is collected at once, not after another job's turn on the GPU",
                 first and job_doc(fid)["parts"][B]["status"] == "done",
                 {n: r["status"] for n, r in job_doc(fid)["parts"].items()})


def g_outage() -> bool:
    FAKE.reset()
    FAKE.info_fail = 2
    fid, _ = started([A])
    run_job(fid)
    blip = job_doc(fid)["parts"][A]["status"] == "done"
    FAKE.reset()
    fid, root = started([A, B])
    submit_by_hand(fid, root, A)
    FAKE.info_fail = 10 ** 6
    F.view(PREFIX, JOB, fid)
    settle()
    d = job_doc(fid)
    down = (d["parts"][A]["status"] == "done" and d["parts"][B]["status"] == "failed"
            and "did not answer" in d["parts"][B]["error"])
    return (check("a target that does not answer for a moment when its models are looked up is asked "
                  "again", blip)
            & check("… one that stays down fails the parts not yet sent, never the one in flight",
                    down, {n: (r["status"], r.get("error")) for n, r in d["parts"].items()}))


def g_unrecorded() -> bool:
    FAKE.reset()
    fid, _ = started([A])
    real = F.record_submission
    F.record_submission = lambda *a, **kw: None
    try:
        run_job(fid)
    finally:
        F.record_submission = real
    d = job_doc(fid)
    return check("a pass whose submission could not be recorded is awaited all the same, never sent "
                 "twice", d["parts"][A]["status"] == "done" and len(FAKE.submitted) == 1,
                 (d["parts"][A], len(FAKE.submitted)))


def g_expired() -> bool:
    FAKE.reset(modes={A: "hang"})
    fid, root = started([A])
    long_ago = time.time() - 13 * 3600
    pid = submit_by_hand(fid, root, A, at=long_ago)
    put_doc(fid, lambda d: {**d, "madeAt": long_ago})
    got = F.view(PREFIX, JOB, fid)
    settle()
    d = job_doc(fid)
    closed = (got["status"] == "done" and d["parts"][A]["status"] == "failed"
              and "not finished in time" in d["parts"][A]["error"]
              and R2.get(F._pointer(PREFIX, fid)) is None
              and pid in FAKE.cancelled and {"prompt_id": pid} in FAKE.interrupts
              and F.running_fill(PREFIX, JOB) is None)
    return check("a job nobody ran for the window is closed when read: its pass cancelled, its parts "
                 "on the CPU fill, its pointer gone, so 🎨 is never held off by it", closed,
                 (d["status"], d["parts"][A].get("error"), FAKE.cancelled))


def g_deferred() -> bool:
    FAKE.reset()
    fid, _ = started([A])
    other = lease.LeaseHolder("atlas-tool", "the-container-going-down")
    key = lease.LeaseKey(F.LEASE_TOOL, "acme", "game1", fid)
    lease.acquire(key, other)
    real = F.DEFER_RECHECK_SECONDS
    F.DEFER_RECHECK_SECONDS = 0.0
    threading.Timer(0.08, lambda: lease.release(key, other)).start()
    try:
        first = F.resume_orphans(wait=True)
    finally:
        F.DEFER_RECHECK_SECONDS = real
    settle()
    return check("a job the old container still held at boot is taken on once its lease is gone",
                 first == [] and job_doc(fid)["status"] == "done", (first, job_doc(fid)["status"]))


def g_serverless() -> bool:
    FAKE.reset()
    fid, root = started([A], run_on="pod")
    run_job(fid)
    d = job_doc(fid)
    body = FAKE.submitted[0] if FAKE.submitted else {"input": {}}
    g = body["input"].get("workflow") or {}
    names = {n["inputs"]["image"] for n in g.values() if n["class_type"] == "LoadImage"}
    imgs = {im["name"]: base64.b64decode(im["image"]) for im in body["input"].get("images") or []}
    carried = (set(imgs) == names and imgs.get(f"ftr_{fid}_{A}.png") == R2.get(f"{root}/{A}.in.png"))
    done = (d["parts"][A]["status"] == "done" and R2.get(f"{root}/{A}.gpu.png") is not None
            and (d["parts"][A].get("usage") or {}).get("seconds") == 6.0)
    FAKE.reset(modes={A: "fail"})
    fid, _ = started([A], run_on="pod")
    run_job(fid)
    d = job_doc(fid)
    failed = d["parts"][A]["status"] == "failed" and "FAILED" in d["parts"][A]["error"]
    real = F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS
    F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = 0.0, 1.0
    try:
        FAKE.reset(modes={A: "flaky404"})
        fid, _ = started([A], run_on="pod")
        run_job(fid)
        flaky = job_doc(fid)["parts"][A]["status"] == "done" and len(FAKE.submitted) == 1
        F.LOST_RECHECK_SECONDS = 0.05
        FAKE.reset(modes={A: "forget"})
        fid, _ = started([A], run_on="pod")
        run_job(fid)
        gone = (job_doc(fid)["parts"][A]["status"] == "failed" and len(FAKE.submitted) == 2
                and "rp1" in FAKE.cancelled)
    finally:
        F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = real
    return (check("on RunPod the job body carries the graph and both images by the graph's names", carried)
            & check("a finished job's picture is kept with the time RunPod billed", done, d["parts"][A])
            & check("a failed RunPod job fails its part", failed)
            & check("a job RunPod 404s for a moment is read again, not paid for twice", flaky)
            & check("one it stops knowing is cancelled there before it is sent again", gone,
                    FAKE.cancelled))


DONE: dict = {}


def finished_redraw() -> tuple[str, dict]:
    """A finished job's files (made once): its id and the bucket's objects."""
    if not DONE:
        FAKE.reset()
        fid, _ = started([A, B])
        run_job(fid)
        DONE.update(fid=fid, objects={k: v[0] for k, v in R2.o.items()})
    return DONE["fid"], DONE["objects"]


def run_real(objects: dict, payload: dict) -> dict:
    """The parts job with the real sheet writer, R2 and the staging disk stood in."""
    import video_to_clip

    install(objects)
    real = video_to_clip.project_paths.resolve
    tmp = Path(tempfile.mkdtemp(prefix="iw-f3-"))
    video_to_clip.project_paths.resolve = lambda: {
        "r2_project_prefix": PREFIX, "staging_root": tmp, "manifest_dir": tmp / "manifests"}
    try:
        return P.run(payload, project_prefix=PREFIX, get=R2.get, put=lambda k, b, ct=None: R2.put(k, b))
    finally:
        video_to_clip.project_paths.resolve = real


def g_take() -> bool:
    fid, objects = finished_redraw()
    root = F.fill_root(PREFIX, JOB, fid)
    install(objects)
    v = P.validate({**request, "gpu": {A: fid, B: fid}})
    made = copy.deepcopy(MADE)
    taken = P.take_redraws(made, v, CUT_ROOT, R2.get)
    after = rgba(R2.get(f"{root}/{A}.gpu.png"))
    m = made_mask(A)
    put_on = (taken == {A: fid, B: fid} and np.array_equal(made["images"][A], after)
              and np.array_equal(made["images"][A][~m], MADE["images"][A][~m])
              and made["report"][A]["filled"] == "gpu")
    # Made on another canvas: the part placed 3 px over (a moved joint, a re-cut).
    moved = copy.deepcopy(MADE)
    moved["images"][A] = np.roll(moved["images"][A], 3, axis=1)
    moved["known"][A] = np.roll(moved["known"][A], 3, axis=1)
    P.take_redraws(moved, v, CUT_ROOT, R2.get)
    stale = (moved["report"][A]["redraw"] == {"fill": fid, "taken": False, "why": "stale"}
             and moved["report"][A].get("filled") != "gpu")
    gone = copy.deepcopy(MADE)
    P.take_redraws(gone, P.validate({**request, "gpu": {A: "fill-000000000000"}}), CUT_ROOT, R2.get)
    missing = gone["report"][A]["redraw"]["why"] == "missing"
    # Rounding alone: a few alpha steps and a few of the frame's own pixels one off. The redraw is
    # still taken, onto the canvas made now: its own pixels are today's.
    nudged = copy.deepcopy(MADE)
    nudged["images"][A][..., 3][::97, ::89] ^= 1
    own = MADE["known"][A] & (MADE["images"][A][..., 3] == 255)
    ys, xs = np.nonzero(own)
    nudged["images"][A][ys[::40], xs[::40], 0] ^= 1
    today = nudged["images"][A][own].copy()
    rounding = (P.take_redraws(nudged, v, CUT_ROOT, R2.get) == {A: fid, B: fid}
                and np.array_equal(nudged["images"][A][own], today))
    # A touch-up that moves pixels between the part and the one over it: the alpha the same, which
    # pixels are made not. Pixels made only now are the CPU fill's (here 1, 2, 3), never the redraw's
    # (it holds the frame's own pixels there, perhaps the occluder's); past a sliver, the redraw is stale.
    core = cv2.erode(own.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=6).astype(bool)
    cy, cx = np.nonzero(core)

    def relabelled(n: int) -> dict:
        out = copy.deepcopy(MADE)
        out["known"][A][cy[:n], cx[:n]] = False
        out["images"][A][cy[:n], cx[:n], :3] = (1, 2, 3)
        return out

    sliver = relabelled(5)
    sliver_kept = (P.take_redraws(sliver, v, CUT_ROOT, R2.get) == {A: fid, B: fid}
                   and bool((sliver["images"][A][cy[:5], cx[:5], :3] == (1, 2, 3)).all()))
    patch = relabelled(900)
    P.take_redraws(patch, v, CUT_ROOT, R2.get)
    relabel_stale = core.sum() >= 900 and patch["report"][A]["redraw"].get("why") == "stale"
    doc = run_real(dict(objects), {**request, "gpu": {A: fid}})
    man = json.loads(R2.get(doc["manifestKey"]))
    region = next(r for r in man["regions"] if r["name"] == A)
    page = rgba(R2.get(man["atlas"]["source_image_path"]))
    tile = page[region["y"]:region["y"] + region["h"], region["x"]:region["x"] + region["w"]]
    shipped = (man["rig_from_frame"].get("gpu") == {A: fid} and doc["gpu"] == {A: fid}
               and doc["parts"][A]["filled"] == "gpu" and doc["parts"][B].get("filled") == "cpu"
               and np.array_equal(tile, after))
    return (check("a redraw taken goes on its part in its made pixels only", put_on)
            & check("one made on another canvas keeps the CPU fill and says it is stale", stale)
            & check("one that is gone keeps the CPU fill and says so", missing)
            & check("rounding alone does not make a redraw stale, and the frame's own pixels are "
                    "today's", rounding)
            & check("a sliver made only now keeps the CPU fill there, the redraw elsewhere", sliver_kept)
            & check("a touch-up that changes which pixels are made makes the redraw stale",
                    relabel_stale, int(core.sum()))
            & check("the sheet ships the redraw taken, and its stamp says which", shipped))


def g_target() -> bool:
    pod, local = F.target_of("pod", "u1"), F.target_of("local", "u1")
    picked = (pod["transport"] == "serverless" and local["transport"] == "http"
              and isinstance(F.transport_for(pod), F.Serverless))
    real = F.user_comfy_env
    F.user_comfy_env = lambda user: ({"COMFY_URL": "https://mine.example/", "CF_ACCESS_CLIENT_ID": "my-id",
                                      "CF_ACCESS_CLIENT_SECRET": "my-secret"} if user == "u1" else {})
    try:
        mine = F.transport_for(local)
        shared = F.transport_for(F.target_of("local", "u2"))
        routed = (mine.base == "https://mine.example" and mine.headers.get("CF-Access-Client-Id") == "my-id"
                  and "shared-secret-not-real" not in json.dumps(mine.headers)
                  and shared.base == FAKE.base and shared.headers.get("CF-Access-Client-Id") == SHARED["CF_ACCESS_CLIENT_ID"]
                  and mine.headers.get("User-Agent") == comfy.USER_AGENT)
        url = os.environ.pop("COMFY_URL")
        try:
            F.transport_for(F.target_of("local", "u2"))
            nowhere = False
        except RuntimeError as e:
            nowhere = "COMFY_URL" in str(e)
        finally:
            os.environ["COMFY_URL"] = url
    finally:
        F.user_comfy_env = real
    return (check("Run generation on picks RunPod or a ComfyUI over HTTP", picked)
            & check("an HTTP job goes to the author's own ComfyUI with their token, never the shared one",
                    routed)
            & check("with no ComfyUI address it says so", nowhere))


def g_refused() -> bool:
    install(CUT_FILES)

    def refused(payload: dict, needle: str) -> bool:
        try:
            F.start(payload, prefix=PREFIX, user="u", run_on="local", run=False)
            return False
        except ValueError as e:
            return needle.lower() in str(e).lower()

    props = [p["name"] for p in CUT.get("props") or [] if p.get("take", True)]
    first = check("a cut with nothing to redraw, a part not made from it, none named, a bad seed and a "
                  "bad placement are refused, saying why",
                  (not props or refused({**PLACE, "parts_to_redraw": props[:1]}, "nothing"))
                  and refused({**PLACE, "parts_to_redraw": ["tail"]}, "tail")
                  and refused({**PLACE, "parts_to_redraw": []}, "parts_to_redraw")
                  and refused({**PLACE, "seed": "x"}, "seed")
                  and refused({**PLACE, "scale": 0}, "scale"))
    F.start({**PLACE, "parts_to_redraw": [A]}, prefix=PREFIX, user="u", run_on="local", run=False)
    return first & check("a second redraw of a cut is refused while one runs (two tabs, a retry: paid "
                         "once)", refused({**PLACE, "parts_to_redraw": [B]}, "still running"))


def g_route() -> bool:
    import ui_server as u

    install({f"{PREFIX}/atlas_config.json": json.dumps({"run_on": "pod"}).encode()})
    pod = u._project_run_on(PREFIX)
    R2.put(f"{PREFIX}/atlas_config.json", json.dumps({"run_on": "local"}).encode())
    local = u._project_run_on(PREFIX)
    R2.put(f"{PREFIX}/atlas_config.json", b"{not json")
    broken = u._project_run_on(PREFIX)
    return (check("the route runs a redraw where the project's Run generation on says, else where the "
                  "service does", pod == "pod" and local == "local" and broken == u._env_run_on())
            & check("… routed per user like a render", u._rig_fill().user_comfy_env is u.resolve_user_comfy_env))


GUARDS = {"graph": g_graph, "inputs": g_inputs, "http": g_http, "models": g_models,
          "fallback": g_fallback, "resume": g_resume, "serverless": g_serverless, "take": g_take,
          "target": g_target, "refused": g_refused, "route": g_route, "race": g_race,
          "inflight": g_inflight, "outage": g_outage, "unrecorded": g_unrecorded, "expired": g_expired,
          "deferred": g_deferred}
t0 = time.time()
for g in GUARDS.values():
    g()
print(f"     guards ran in {time.time() - t0:.1f} s")


# --- mutants: each must turn its guard red -------------------------------------------------------


def patched(obj, name, value):
    real = getattr(obj, name)
    setattr(obj, name, value)
    return lambda: setattr(obj, name, real)


real_graph, real_input, real_after = F.graph, F.model_input, F.after_of
real_poll, real_submit = F.Http.poll, F.Serverless.submit


def unmasked(*a, **kw):
    g = real_graph(*a, **kw)
    g["sample"]["inputs"]["latent_image"] = ["enc", 0]
    return g


def failed_as_running(self, ref):
    state, got, usage = real_poll(self, ref)
    return ("running", None, None) if state == "failed" else (state, got, usage)


def no_images(self, g, images):
    return real_submit(self, g, {})


def grey_hole(img, made):
    """The graph before the real runs: what the part covers shown grey, the CPU fill dropped."""
    out = real_input(img, made)
    m = cv2.resize(made.astype(np.uint8), (out.shape[1], out.shape[0]), interpolation=cv2.INTER_NEAREST)
    out[m.astype(bool)] = GREY
    return out


def history_first(self, ref):
    """Polling as before the review: the history, then the queue."""
    pid = ref["promptId"]
    if comfy.history_entry(self.base, pid, self.headers, self.TIMEOUT) is None:
        if self._queued(pid):
            return "running", None, None
        raise F.Lost(f"ComfyUI has no prompt {pid}")
    return real_poll(self, ref)


real_pass = F._pass
real_redrawn = P.redrawn


MUTANTS = [
    ("graph", "a FLUX-dev model named", lambda: patched(F, "MODELS", {
        **F.MODELS, ("UNETLoader", "unet_name"): "flux1-dev.safetensors"})),
    ("graph", "the noise mask left out", lambda: patched(F, "graph", unmasked)),
    ("graph", "T6's sampler settings not kept", lambda: patched(F, "STEPS", 4)),
    ("inputs", "the part's canvas shown with no white round it",
     lambda: patched(F, "model_input", lambda img, made: real_input(
         np.dstack([img[..., :3], np.full(img.shape[:2], 255, np.uint8)]), made))),
    ("inputs", "what it covers shown grey, the CPU fill dropped", lambda: patched(F, "model_input", grey_hole)),
    ("graph", "the made pixels drawn from nothing (denoise 1.0)", lambda: patched(F, "DENOISE", 1.0)),
    ("http", "the redraw put over the frame's own pixels too", lambda: patched(F, "after_of", lambda img, made, res: real_after(img, img[..., 3] > 0, res))),
    ("http", "the silhouette redrawn", lambda: patched(F, "after_of", lambda img, made, res: np.dstack([
        real_after(img, made, res)[..., :3], np.full(img.shape[:2], 255, np.uint8)]))),
    ("models", "a model looked up by its exact name only",
     lambda: patched(F, "installed_as", lambda want, have: [h for h in have if h == want])),
    ("fallback", "a failed pass taken as still running", lambda: patched(F.Http, "poll", failed_as_running)),
    ("fallback", "no timeout", lambda: patched(F, "timed_out", lambda since: False)),
    ("resume", "a pass in flight submitted again", lambda: patched(F, "needs_submit", lambda rec: True)),
    ("resume", "a lost pass submitted again and again", lambda: patched(F, "ATTEMPTS", 10 ** 9)),
    ("resume", "a job another container holds taken on",
     lambda: patched(lease, "acquire", lambda *a, **kw: True)),
    ("serverless", "the images left out of the job", lambda: patched(F.Serverless, "submit", no_images)),
    ("take", "a stale redraw taken", lambda: patched(P, "redraw_problem", lambda *a: "")),
    ("take", "the stored redraw taken whole, the frame's own pixels as they were then",
     lambda: patched(P, "redrawn", lambda img, known, after, old: after.copy())),
    ("take", "the redraw put on pixels made only now",
     lambda: patched(P, "redrawn", lambda img, known, after, old: real_redrawn(img, known, after, np.ones_like(old)))),
    ("take", "which pixels are made not compared", lambda: patched(P, "MADE_SLIVER_PX", 10 ** 9)),
    ("serverless", "a 404 taken for lost at once", lambda: patched(F, "lost_for_good", lambda since, lost: True)),
    ("serverless", "a lost job sent again without cancelling it",
     lambda: patched(F.Serverless, "cancel", lambda self, ref: None)),
    ("race", "the history read before the queue", lambda: patched(F.Http, "poll", history_first)),
    ("inflight", "a pass in flight left for the GPU's turn",
     lambda: patched(F, "_pass", lambda key, root, part, t, models, hold: None if models is None
                     else real_pass(key, root, part, t, models, hold))),
    ("outage", "the models asked once", lambda: patched(F, "MODEL_TRIES", 1)),
    ("expired", "an old job resumed forever, never closed", lambda: patched(F, "RESUME_WINDOW_HOURS", 10.0 ** 9)),
    ("deferred", "a job held at boot never looked at again", lambda: patched(F, "DEFER_RECHECKS", 0)),
    ("refused", "a second redraw of a running cut queued", lambda: patched(F, "running_fill", lambda *a: None)),
    ("target", "the shared token sent to the author's own ComfyUI",
     lambda: patched(comfy, "routed_headers", lambda base, env: dict(base))),
    ("route", "the project's Run generation on ignored",
     lambda: patched(__import__("ui_server"), "RUN_ON_OPTIONS", {})),
]

print("\nmutants: each must turn its guard red")
t0 = time.time()
for guard, what, plant in MUTANTS:
    undo = plant()
    QUIET[0] = True
    try:
        red = not GUARDS[guard]()
    except Exception:  # noqa: BLE001 — a mutant that breaks the job is caught too
        red = True
    finally:
        settle(2.0)
        QUIET[0] = False
        undo()
    check(f"mutant caught by {guard}: {what}", red)
print(f"     mutants ran in {time.time() - t0:.1f} s")

FAKE.server.shutdown()
print(f"\n{len(FAILED)} failed" if FAILED else "\nall passed", flush=True)
# A thread a mutant left waiting must not hold the process open.
os._exit(1 if FAILED else 0)
