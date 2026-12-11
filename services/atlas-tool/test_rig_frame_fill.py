"""Frame to rig F3: the GPU redraw (`rig_frame_fill.py`) and taking it per part (`rig_frame_parts`).

Run:  py test_rig_frame_fill.py   (from services/atlas-tool, PYTHONPATH=../_shared:.)

No GPU, no R2, no RunPod. A fake ComfyUI and a fake RunPod endpoint answer on localhost; their
"model" paints the masked area of the latent's start picture one colour (PAINT), so what the job
takes from it can be told from what it keeps. R2 is a dict with real preconditions (the lease reads it
too). The cut is the F2 gate's fixture (`fixtures/rig_from_frame/parts/`). Asserted:

- graph: one masked pass is ComfyUI core nodes only, every link resolves, the model files are the T6
  variant blueprint's (one transfer serves both), its sampler settings are T6's, the noise mask is
  the part's mask and Differential Diffusion's strength map (0.75 at a hidden area's edge, 0.95 in its
  core), the edit node is shown the part with what it covers one flat HOLE colour its
  instruction names, and the latent starts from the CPU fill (the owner's frame: shown the CPU fill,
  the edit model gave it back);
- inputs: the canvases are the parts job's own; what is redrawn is a part's made pixels but for its
  soft rim (`made_of`: a part that hides nothing is not redrawn); the model
  is shown the part alone (white round it, what it covers HOLE, never the CPU fill, its own pixels as
  drawn) and its latent starts from it CPU-filled, its long side 1024 and a multiple of 16; a prop
  and a part that hides too little keep the CPU fill and say why; fill.json names no address and no
  secret;
- http: each part's pass runs once on a ComfyUI over HTTP, under the fill's own names; the redraw
  goes into the made pixels and is blended into the frame's own round them — those farther than
  REDRAW_REACH and the silhouette are the canvas's; the job ends `done`, its boot pointer gone;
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
- serverless: on RunPod the job body carries the graph and its three images by the graph's names; a
  finished job's picture and billed time are kept; a failed job fails its part, and one a worker
  refused for a model file it lacks names the file; a job RunPod 404s for a moment is read again, one
  it stops knowing is cancelled before it is sent again; a job body is under RunPod's 10 MB /run cap;
- openai: 🎨 on OpenAI is refused before anything is made with no key on atlas-tool; its job records
  the model, never the key; each pass is sent once as GPT Image takes it (OPENAI_MODEL at
  OPENAI_QUALITY, its own words and OPENAI_ASK, its picture centred in the size nearest its shape on
  white, the mask transparent over its made pixels and their reach) and the answer goes back where it
  was drawn; OpenAI's tokens are kept; a 429 is asked again, a refusal fails its part in OpenAI's
  words, a key OpenAI refuses fails the job before any picture is sent and is never stored or shown,
  and a pass a restart lost is sent again once;
- take: a redraw taken goes into the sheet's part (its made pixels and the blend round them, no
  farther) and the sheet's stamp; one
  made on another canvas (a re-cut, a moved joint), one whose made pixels a touch-up changed, or one
  gone keeps the CPU fill and says why; rounding alone does not make it stale, and a sliver made only
  now keeps the CPU fill;
- target: the Rigger's pick (`runOn`) is serverless or HTTP, anything else refused; an HTTP job goes to
  the author's own ComfyUI when they have one, with their token and never the shared one;
- pod: 🎨 on an R&D pod takes the first pod RunPod reports running whose ComfyUI answers on a GPU, by
  id; none running refuses it before anything is made, a pod with no GPU is not taken, the pod is sent
  no Cloudflare token, and one stopped before the job runs fails its parts;
- route: the route queues 🎨 where the request says, serverless when it names nowhere — whatever the
  project's ⚙ Run generation on says — and refuses a place it does not know;
- refused: a part not made from the cut, none named, a bad seed, a bad placement, and a second redraw
  of a cut while one runs; but a redraw of parts that hide nothing (or a seam) is no error: nothing
  is queued or stored and each is said, and named with a part that hides enough, that part alone is
  redrawn;
- crops (High detail): a padded crop round each hidden area covers every made pixel, scaled up a
  whole number of times within Qwen-Image's sizes and shown more of the part than it is stitched
  into; two areas apart are never averaged; a model answering its start picture stitches back
  exactly at 1×; a torso longer than 1024 keeps its fine detail through High detail, not Standard;
- match: a redraw smoother or softer than the art round it is given its grain and sharpness, one as
  detailed is left alone, flat art gets no grain; seam: the redraw is feathered into the frame's own
  pixels round what it makes (GROW px; a remove pass: a RIM taken whole, the occluder's outline
  redrawn, then to REDRAW_REACH): no line at its edge, what it makes the model's as drawn, never on a
  soft edge; the own pixels farther off and the silhouette untouched;
- cast: what is left of HOLE in a redraw is taken out (Standard and High detail) at the same
  luminance, its drawing kept; a redraw with no cast and the own pixels are left as they are;
- face: the head's record keeps the face features the cut says it hides and what covers them, and its
  pass is told to remove what covers it by name and show the face behind, naming them, from pure
  noise; a head job made before runs as it was made (#2045's hole, words and core); every other
  part's instruction is #2041's word for word;
- remove: the torso is shown what covers it as the frame shows it (the arm folded over it), started
  from that, told to remove it by name (a leg too) and redrawn from pure noise, its noise mask
  reaching REDRAW_REACH px into its own pixels; every part but the head keeps its hole; a torso job
  made before runs as it was made;
- kept: what a remove pass kept of what covers the part is measured against the part as the frame
  shows it, and what it left as the canvas (the white it is shown on painted in); a pass that drew it
  back, or painted the background where the part goes on, is made again from another seed, up to
  REMOVE_TRIES, the best that removed it taken (what it left is the CPU fill); a part each of whose
  passes drew it back fails, naming it, on its CPU fill; a job made before is taken as it comes, and
  a part shown a hole is never made again;
- armed: the torso's pass checks its own decoded picture in the same graph (SAM 3.1 asked for an arm
  and a sleeve, what it finds the saved picture's alpha); what it drew of them counts only the pixels
  it painted, not what it left as the CPU fill; a pass SAM finds one in is made again though
  `kept_of` passes it, then fails on the CPU fill; one that drew none is taken; only the torso is
  checked; a target without SAM runs it unchecked; on RunPod and in High detail (the crops' finds
  stitched) alike;
- detail: a High detail job runs a pass per crop, each shown exactly its crop (what it covers HOLE;
  the torso: what covers it) and started from it CPU-filled, stitched at the canvas's size into its made pixels only; a part
  left between passes goes on from there; the quality round-trips and an unknown one is refused;
- leak: where a redraw paints the white its part is shown on in from the outline (made or blended),
  the canvas's pixels stay; a white it draws inside the part is taken;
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
# What RunPod answered the owner's 08:37 job on 2026-12-02, the edit model not yet on the volume: the
# worker's ComfyUI refusing the graph, the file named past the first 300 characters.
NO_FILE_ERROR = (
    "/prompt rejected (400): {\"error\": {\"type\": \"prompt_outputs_failed_validation\", \"message\": "
    "\"Prompt outputs failed validation\", \"details\": \"\", \"extra_info\": {}}, \"node_errors\": "
    "{\"unet\": {\"errors\": [{\"type\": \"value_not_in_list\", \"message\": \"Value not in list\", "
    "\"details\": \"unet_name: 'qwen_image_edit_2509_fp8_e4m3fn.safetensors' not in "
    "['qwen_image_fp8_e4m3fn.safetensors']\", \"extra_info\": {\"input_name\": \"unet_name\"}}], "
    "\"dependent_outputs\": [\"save\"], \"class_type\": \"UNETLoader\"}}} [worker abc123]")
DEADLINE = 3.0
# RunPod's fixed payload cap on /run (docs/INFRA.md "A render does NOT come back through RunPod"): a
# serverless pass carries its three pictures base64 in the job body. The owner's biggest real pass
# picture (a High detail thigh crop, 912x1632) is 0.69 MB, so a real body is ~2 MB.
RUNPOD_RUN_CAP = 10_000_000
# The denoise the real A/B picked on the owner's frame (2026-12-02): at 0.9 and 1.0 throughout the
# model kept the HOLE colour; at 0.75 it painted the part there, but kept the CPU fill's shapes where a
# hole is wide (one eye behind the glasses, no lips under a hand) until the core went to 0.95.
WANT_DENOISE, WANT_CORE = 0.75, 0.95
# A remove pass that keeps what covers the part is made again until it has been made this many times.
WANT_TRIES = 3
# The torso's pass checked for an arm or a sleeve it painted: SAM 3.1, as calibrated on 15 passes judged
# by eye on frame 80 (2026-12-07).
WANT_ARM_WORDS, WANT_ARM_MAX, WANT_SAM_THRESHOLD = ("arm", "sleeve"), 0.05, 0.3
WANT_SAM_CKPT = "sam3.1_multiplex_fp16.safetensors"


def patched(obj, name, value):
    real = getattr(obj, name)
    setattr(obj, name, value)
    return lambda: setattr(obj, name, real)


def check(label: str, cond, detail: str = "") -> bool:
    if not QUIET[0]:
        print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + str(detail)}")
        if not cond:
            FAILED.append(label)
    return bool(cond)


def png(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(a).save(buf, "PNG", compress_level=1)
    return buf.getvalue()


def rgba(blob: bytes) -> np.ndarray:
    return np.array(Image.open(io.BytesIO(blob)).convert("RGBA"))


def near(m: np.ndarray, r: int) -> np.ndarray:
    """`m` grown `r` px (a disc)."""
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1,) * 2)
    return cv2.dilate(m.astype(np.uint8), k).astype(bool)


# The real composite, for guards that check a job's picture against it while a mutant replaces it.
AFTER_OF, DETAIL_AFTER = F.after_of, F.detail_after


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
    """What a pass redraws of a part: its made pixels but for its soft rim."""
    return (MADE["images"][part][..., 3] > 0) & ~MADE["known"][part] & ~MADE["rim"][part]


# --- the fake ComfyUI and RunPod ---------------------------------------------------------------

CORE = {"LoadImage", "ImageToMask", "UNETLoader", "CLIPLoader", "VAELoader", F.EDIT_NODE, "VAEEncode",
        "SetLatentNoiseMask", "ModelSamplingAuraFlow", "CFGNorm", "DifferentialDiffusion", "KSampler",
        "VAEDecode", "SaveImage", "CheckpointLoaderSimple", "CLIPTextEncode", F.SAM_NODE, "MaskComposite",
        "JoinImageWithAlpha"}


def paint(image: bytes, mask: bytes, colour=PAINT) -> bytes:
    """The fake model: the masked area of the latent's start picture painted PAINT (`colour`), the
    rest as it was (a noise mask keeps the latent there)."""
    img = np.array(Image.open(io.BytesIO(image)).convert("RGB"))
    m = np.array(Image.open(io.BytesIO(mask)).convert("L")) > 127
    img[m] = colour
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
    "armed" (SAM finds what it painted: a checked picture's alpha 0 there; "armed1": the first pass
    only), "echo" (the model answers its start picture), "echo1" (echo the first pass under that name, paint
    the ones after), "white" (paint the masked area white; "white1": the first pass only), "fail"
    (an execution error), "nofile" (RunPod: the
    worker's ComfyUI refused the graph for a model file), "hang" (never ends), "reject" (/prompt answers 500), "forget"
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
                if u.path == "/system_stats":
                    return self._json(200, {"system": {}, "devices": [{"name": fake.device, "type": fake.device}]})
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
                if u.path.startswith("/openai/models/"):
                    return fake.openai_model(self, u.path.rsplit("/", 1)[-1])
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
                if u.path == "/openai/images/edits":
                    return fake.openai_edit(self, body)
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
        self.echoed: set[str] = set()
        self.down = False
        self.info_fail = 0
        self.device = "cuda"
        self.n = 0
        self.edits: list[dict] = []
        self.openai_mode = ""
        self.openai_busy = 0

    def mode_of(self, g: dict) -> str:
        prefix = g["save"]["inputs"]["filename_prefix"] if "save" in g else ""
        return next((m for k, m in self.modes.items() if k in prefix), "")

    def object_info(self, node: str) -> dict:
        if node in self.missing:
            return {}
        fields = {f: n for (cls, f), n in [*F.MODELS.items(), *F.SAM_FILES.items()] if cls == node}
        if node in (F.EDIT_NODE, F.SAM_NODE):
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

    def taken_mode(self, g: dict) -> str:
        """The mode a pass is taken in: "echo1" / "white1" echo / paint white the first pass under its
        name and paint PAINT the ones after."""
        mode = self.mode_of(g)
        if mode not in ("echo1", "white1", "armed1"):
            return mode
        prefix = g["save"]["inputs"]["filename_prefix"]
        first = prefix not in self.echoed
        self.echoed.add(prefix)
        return mode[:-1] if first else ""

    def result(self, g: dict, images: dict, mode: str | None = None) -> bytes:
        """The picture the fake model answers; a checked graph's (`sam_join`) with what SAM "found" as
        its alpha, 0 where found: the painted area in "armed" mode, nothing otherwise."""
        m = self.mode_of(g) if mode is None else mode
        start = images[g[g["enc"]["inputs"]["pixels"][0]]["inputs"]["image"]]
        mask = images[g["mask_img"]["inputs"]["image"]]
        out = start if m == "echo" else paint(start, mask, (255, 255, 255) if m == "white" else PAINT)
        if "sam_join" not in g:
            return out
        rgb = np.array(Image.open(io.BytesIO(out)).convert("RGB"))
        alpha = np.full(rgb.shape[:2], 255, np.uint8)
        if m == "armed":
            alpha[np.array(Image.open(io.BytesIO(mask)).convert("L")) > 127] = 0
        return png(np.dstack([rgb, alpha]))

    def prompt(self, h, g: dict) -> None:
        mode = self.taken_mode(g)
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
        self.outputs[name] = self.result(p["g"], p["images"], p["mode"])
        return {pid: {"status": {"status_str": "success", "completed": True, "messages": []},
                      "outputs": {"save": {"images": [{"filename": name, "subfolder": "", "type": "output"}]}}}}

    def queue(self) -> dict:
        running = [[0, pid, {}, {}, []] for pid, p in self.prompts.items()
                   if p["mode"] == "hang" or (p["mode"] not in ("forget",) and not p.get("flipped")
                                              and (p["seen"] <= self.polls or p["mode"] == "race"))]
        return {"queue_running": running[:1], "queue_pending": running[1:]}

    def openai_refused(self, h) -> bool:
        """OpenAI's own 401 for a bad key: its message quotes the key, masked but for its ends."""
        if h.headers.get("Authorization") == f"Bearer {OPENAI_TEST_KEY}":
            return False
        h._json(401, {"error": {"message": f"Incorrect API key provided: {h.headers.get('Authorization')}.",
                                "type": "invalid_request_error", "code": "invalid_api_key"}})
        return True

    def openai_model(self, h, model: str) -> None:
        if self.openai_refused(h):
            return
        if model != F.OPENAI_MODEL:
            return h._json(404, {"error": {"message": f"The model '{model}' does not exist"}})
        h._json(200, {"id": model, "object": "model"})

    def openai_edit(self, h, body: bytes) -> None:
        """GPT Image as a fake: the transparent area of the mask painted PAINT, the picture as it was
        elsewhere; `busy` answers 429 first (`openai_busy` times), `refuse` its safety refusal."""
        boundary = h.headers["Content-Type"].split("boundary=", 1)[1].encode()
        parts = {}
        for part in body.split(b"--" + boundary):
            head, _, data = part.partition(b"\r\n\r\n")
            m = re.search(rb'name="([^"]+)"', head)
            if m:
                parts[m.group(1).decode()] = data[:-2] if data.endswith(b"\r\n") else data
        self.edits.append(parts)
        if self.openai_refused(h):
            return
        if self.openai_busy:
            self.openai_busy -= 1
            return h._json(429, {"error": {"message": "Rate limit reached", "code": "rate_limit_exceeded"}})
        if self.openai_mode == "refuse":
            return h._json(400, {"error": {"message": "Your request was rejected by the safety system.",
                                           "code": "moderation_blocked"}})
        img = np.array(Image.open(io.BytesIO(parts["image"])).convert("RGB"))
        clear = np.array(Image.open(io.BytesIO(parts["mask"])).convert("RGBA"))[..., 3] == 0
        img[clear] = PAINT
        h._json(200, {"created": 1, "data": [{"b64_json": base64.b64encode(png(img)).decode()}],
                      "usage": {"input_tokens": 1200, "output_tokens": 1500, "total_tokens": 2700}})

    def runpod_run(self, h, job: dict) -> None:
        g = job["input"]["workflow"]
        images = {im["name"]: base64.b64decode(im["image"]) for im in job["input"].get("images") or []}
        self.n += 1
        jid = f"rp{self.n}"
        self.submitted.append(copy.deepcopy(job))
        self.runs[jid] = {"g": g, "images": images, "mode": self.taken_mode(g), "seen": 0}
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
        if r["mode"] == "nofile":
            return h._json(200, {"id": jid, "status": "FAILED", "error": NO_FILE_ERROR,
                                 "executionTime": 900, "delayTime": 500})
        if graph_problem(r["g"], set(r["images"])):
            return h._json(200, {"id": jid, "status": "COMPLETED", "executionTime": 100,
                                 "output": {"error": graph_problem(r["g"], set(r["images"]))}})
        name = f"{r['g']['save']['inputs']['filename_prefix']}_00001_.png"
        out = base64.b64encode(self.result(r["g"], r["images"], r["mode"])).decode()
        h._json(200, {"id": jid, "status": "COMPLETED", "executionTime": 5000, "delayTime": 1000,
                      "output": {"images": [{"filename": name, "image": out}]}})


FAKE = Fake()
SHARED = {"CF_ACCESS_CLIENT_ID": "shared-id-not-real", "CF_ACCESS_CLIENT_SECRET": "shared-secret-not-real"}
os.environ.update(SHARED)
os.environ["COMFY_URL"] = FAKE.base
os.environ["RUNPOD_API_KEY"] = "test-runpod-key-not-real"
os.environ["RUNPOD_ENDPOINT_ID"] = "ep-test"
batch_atlas._runpod_endpoint_base = lambda endpoint: f"{FAKE.base}/v2/{endpoint}"
OPENAI_TEST_KEY = "sk-test-openai-key-not-real"
os.environ[F.OPENAI_KEY_ENV] = OPENAI_TEST_KEY
F.OPENAI_BASE = f"{FAKE.base}/openai"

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
    doc = F.start({**PLACE, "parts_to_redraw": parts, "seed": seed, "cutEtag": '"cut-1"', "runOn": run_on},
                  prefix=PREFIX, user="u-author", run=False)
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
HOLED = next(n for n in BIG if not F.removes(n))


# --- guards ------------------------------------------------------------------------------------


def g_graph() -> bool:
    g = F.graph("a.png", "a_start.png", "a_mask.png", F.prompt_for("torso"), 5, F.Serverless().models(),
                "ftr_x")
    have = {"a.png", "a_start.png", "a_mask.png"}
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
              == "a_mask.png")
    started_from = g[g[noise["inputs"]["samples"][0]]["inputs"]["pixels"][0]]["inputs"].get("image")
    edits = [g[s[k][0]] for k in ("positive", "negative")]
    shown = [g[e["inputs"]["image1"][0]]["inputs"].get("image") for e in edits]
    square = np.zeros((200, 200), bool)
    square[50:150, 50:150] = True
    st = F.strength(square, F.core_of("head"))
    row = st[100, :100].astype(int)
    edge = int(round(WANT_DENOISE / WANT_CORE * 255))
    ramp = (int(row[50 - F.GROW]), int(st[100, 100]), int(row[50 - F.GROW - 1]),
            bool(np.all(np.diff(row[50 - F.GROW:100]) >= 0)))
    face = F.graph("a.png", "a_start.png", "a_mask.png", F.prompt_for("head"), 5, F.Serverless().models(),
                   "ftr_x", F.core_of("head"))
    fs = face["sample"]["inputs"]
    return (check("one pass is ComfyUI core nodes only, every link resolving",
                  not graph_problem(g, have), graph_problem(g, have))
            & check("its model files are the T6 variant blueprint's", {f: n for (_c, f), n in F.MODELS.items()}
                    == {f: t6_models[f] for f in ("unet_name", "clip_name", "vae_name")}, F.MODELS)
            & check("its sampler settings are T6's (20 steps, CFG 2.5, CFGNorm 1, shift 3, euler simple)",
                    all(s[k] == ks[k] for k in ("steps", "cfg", "sampler_name", "scheduler"))
                    and g["shift"]["inputs"]["shift"] == shift and g["norm"]["inputs"]["strength"] == norm,
                    s)
            & check(f"a part's hidden areas are noised {WANT_DENOISE} of the way, its noise mask the made "
                    "pixels grown (#2041's graph: deeper, the torso grew an arm)",
                    s["denoise"] == WANT_DENOISE and s["model"] == ["norm", 0] and "dd" not in g
                    and F.core_of("torso") == F.core_of("hand_l") == WANT_DENOISE
                    and np.array_equal(F.strength(square), F._grown(square)), s["denoise"])
            & check(f"the head's are noised {WANT_DENOISE} at their edge and {WANT_CORE} in their core "
                    "(Differential Diffusion: a face is drawn there; the owner's frame, real passes)",
                    fs["denoise"] == WANT_CORE
                    and face[fs["model"][0]]["class_type"] == "DifferentialDiffusion"
                    and face[fs["model"][0]]["inputs"]["model"] == ["norm", 0]
                    and not graph_problem(face, have)
                    and abs(ramp[0] - edge) <= 6 and ramp[1:] == (255, 0, True),
                    (fs["denoise"], ramp, edge))
            & check("the latent's noise mask is the part's mask, and the latent starts from the CPU "
                    "fill (`a_start.png`), never from what the edit node is shown",
                    masked and started_from == "a_start.png", started_from)
            & check("the edit node (both conditionings) is shown the part with its hole (`a.png`), "
                    "never the CPU fill: shown the CPU fill, the edit model gave it back (the owner's "
                    "frame, 1.9–5.7 / 255 off it)",
                    all(e["class_type"] == F.EDIT_NODE for e in edits) and shown == ["a.png", "a.png"],
                    shown)
            & check("a part's instruction names the HOLE colour as where it is hidden, names the part, "
                    "and keeps everything else",
                    all(f"flat {F.HOLE_NAME} area" in F.prompt_for(n) for n in ("shin_l", "tail"))
                    and f"flat {F.HOLE_NAME} area" in F.prompt_for("torso", remove=False)
                    and "upper arm" in F.prompt_for("upper_arm_l") and "Do not draw arms" in
                    F.prompt_for("torso", remove=False) and F.KEEP in F.prompt_for("neck")
                    and F.KEEP in F.prompt_for("tail"))
            & check("…but the torso's is told to remove the arms in front of it and show it behind them "
                    "(shown a hole the arm's shape, it drew the arm back: the owner's frame)",
                    F.removes("torso") and not any(F.removes(n) for n in ("neck", "pelvis", "hand_l"))
                    and F.prompt_for("torso").startswith("Remove the arms, hands or fingers in front of "
                                                         "this shirt and body")
                    and F.HOLE_NAME not in F.prompt_for("torso") and F.KEEP in F.prompt_for("torso"),
                    F.prompt_for("torso"))
            & check("…and the head's to remove what covers it, by name, and show the face behind (shown "
                    "a hole the hand's shape, it drew a finger back: the owner's head)",
                    F.removes("head") and F.prompt_for("head", covers=["prop_glasses", "hand_r"]).startswith(
                        "Remove the glasses and the hand and fingers in front of this face")
                    and F.HOLE_NAME not in F.prompt_for("head") and F.KEEP in F.prompt_for("head"),
                    F.prompt_for("head", covers=["prop_glasses", "hand_r"])))


def g_inputs() -> bool:
    install(CUT_FILES)
    P.build = REAL_BUILD
    try:
        doc = F.start({**PLACE, "runOn": "local", "seed": 3, "cutEtag": '"cut-1"'}, prefix=PREFIX, user="u-author",
                      run=False)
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

        covered = MADE["seen"][n][..., :3][made].astype(np.int16)
        seen[n] = (int(made.sum()), off(made, covered if F.removes(n) else np.array(F.HOLE)),
                   off(outside, 255), off(own, cpu[..., :3][own]),
                   off(made, cpu[..., :3][made]), bool(doc["parts"][n].get("removes")))
    holed = {n: s for n, s in seen.items() if not F.removes(n)}
    alone = (any(s[0] for s in holed.values())
             and all(s[1] < 1 and s[2] < 3 and s[3] < 8 and not s[5] for s in holed.values()))
    removing = {n: s for n, s in seen.items() if F.removes(n)}
    covers = (set(removing) == {"torso", "head"}
              and all(s[0] > 1000 and s[1] < 8 and s[2] < 3 and s[3] < 8 and s[4] > 20 and s[5]
                      for s in removing.values()))
    secret = json.dumps(doc["target"])
    return (check("every part that hides enough is queued; a prop and a part hiding too little keep "
                  "the CPU fill and say why", queued == want and told, (sorted(queued), doc["skipped"]))
            & check("the canvases are the parts job's own, and what is redrawn is their made pixels",
                    same and mask_ok)
            & check("the model is shown the part alone: white round it, what it covers one flat HOLE "
                    "colour (never the CPU fill), its own pixels as drawn", alone, seen)
            & check("…but the torso and the head are shown what covers them as the frame shows it (the "
                    "arm folded over the torso, the glasses on the face: the parts job's `seen`), never "
                    "the CPU fill, and their records say so", covers, removing)
            & check("… its long side 1024, each side a multiple of 16", sized)
            & check("fill.json says where it runs, and names no address and no secret",
                    doc["target"] == {"transport": "http", "runOn": "local", "user": "u-author"}
                    and "http" not in secret.replace('"http"', "") and "secret" not in secret))


# #2041's instruction for the torso, word for word: the face's change leaves every other part's alone,
# and a torso job made before the torso was shown what covers it keeps it.
TORSO_SAID = ("The flat magenta area is where this shirt and body is hidden. Paint all of it as the shirt "
              "and body continuing there behind where the arms and hands were: the same fabric, folds, "
              "print, colours, lighting and shading as round it, so no magenta is left. Do not draw arms, "
              "hands or fingers.")
NO_EYEWEAR = "The face wears no glasses, sunglasses or other eyewear and nothing is in front of it"


def g_face() -> bool:
    # The owner's NellyRigtest frame 10: told "head … skin, eyes, hair", the model drew the glasses'
    # rims back as frames and the mouth under a hand as a cheek with no lips (#2045); shown a hole the
    # shape of the hand at the chin, it drew a finger back on the cheek (2026-12-03). The head is shown
    # what covers it, told to remove it by name and which features are behind.
    FAKE.reset()
    other = HOLED
    fid, root = started(["head", other])
    recs = job_doc(fid)["parts"]
    hides = MADE["hides"].get("head") or []
    covers = MADE["covers"].get("head") or []
    ran = run_job(fid)
    said = {g["save"]["inputs"]["filename_prefix"].rsplit(f"{fid}_", 1)[-1]: g["pos"]["inputs"]["prompt"]
            for g in FAKE.submitted}
    cores = {g["save"]["inputs"]["filename_prefix"].rsplit(f"{fid}_", 1)[-1]:
             (g["sample"]["inputs"]["denoise"], "dd" in g) for g in FAKE.submitted}
    told = said.get("head") or ""
    mouth = F.prompt_for("head", "standard", ["mouth"], True, ["hand_r"])
    # A head job queued before the head removed what covers it: no `removes` in its record, its in.png
    # the hole. Resumed after, it runs as it was made: the hole, #2045's words, its core deepened.
    FAKE.reset()
    old, old_root = started(["head"])
    cpu, made = rgba(R2.get(f"{old_root}/head.cpu.png")), made_mask("head")
    R2.put(f"{old_root}/head.in.png", png(F.model_input(cpu, made)))
    put_doc(old, lambda d: {**d, "parts": {"head": {k: x for k, x in d["parts"]["head"].items()
                                                    if k not in ("removes", "covers")}}})
    ran_old = run_job(old)
    g = FAKE.submitted[0] if FAKE.submitted else None
    kept = g is not None and (
        (g["sample"]["inputs"]["denoise"], "dd" in g) == (WANT_CORE, True)
        and g["pos"]["inputs"]["prompt"] == F.prompt_for("head", "standard", hides, False)
        and NO_EYEWEAR in g["pos"]["inputs"]["prompt"])
    return (check("the head's record names the face features its hidden pixels cover (the cut's face "
                  "mesh) and what covers them; no other part's names features",
                  hides and covers and recs["head"].get("hides") == hides
                  and recs["head"].get("covers") == covers and "hides" not in recs[other],
                  (hides, covers, recs["head"].get("hides"), recs["head"].get("covers")))
            & check("the head's pass is told to remove what covers it, by name, and which features to "
                    "paint behind it",
                    ran and told == F.prompt_for("head", "standard", hides, True, covers)
                    and told.startswith("Remove the ") and "prop_glasses" in covers
                    and "the glasses" in told.split(" in front of this face")[0]
                    and all(F.FACE_SAID[f] in told for f in hides) and F.HOLE_NAME not in told, told)
            & check("…naming only what is hidden and what covers it (a hand over the mouth: the lips, "
                    "not the eyes, and no eyewear)",
                    F.FACE_SAID["mouth"] in mouth and F.FACE_SAID["eyes"] not in mouth
                    and "hand and fingers" in mouth and "eyewear" not in mouth
                    and "eyewear" in F.prompt_for("head", covers=["prop_glasses"]), mouth)
            & check("…and its pass is redrawn from pure noise (1.0, no Differential Diffusion), every "
                    "other part's at 0.75", cores.get("head") == (1.0, False)
                    and cores.get(other) == (WANT_DENOISE, False), cores)
            & check("every other part's instruction is #2041's, word for word (the torso's for a job "
                    "made before it was shown what covers it)",
                    F.prompt_for("torso", remove=False) == TORSO_SAID + F.KEEP
                    and said.get(other) == F.prompt_for(other) and "eyewear" not in said.get(other, ""),
                    said.get(other))
            & check("…and a head job made before runs as it was made: the hole, #2045's words, its core "
                    "deepened", ran_old and kept, g and (g["sample"]["inputs"]["denoise"], "dd" in g)))


def g_remove() -> bool:
    # The owner's NellyRigtest frame 10: shown a hole the shape of the arm folded over it, every graph
    # drew the torso's arm back (a sleeve, a forearm and hand); shown the arm and told to remove it,
    # the model drew the hoodie's front.
    FAKE.reset()
    other = next(n for n in BIG if n != "head" and not F.removes(n))
    fid, root = started(["torso", other])
    ran = run_job(fid)
    sent = {g["save"]["inputs"]["filename_prefix"].rsplit(f"{fid}_", 1)[-1]: g for g in FAKE.submitted}
    made = made_mask("torso")
    t, o = sent.get("torso"), sent.get(other)
    shown = R2.get(f"{root}/torso.in.png")
    covered = F.start_input(MADE["seen"]["torso"], made)
    covers = job_doc(fid)["parts"]["torso"].get("covers") or []
    said = F.prompt_for("torso", "standard", (), True, covers)

    def upload(g: dict, node: str) -> bytes | None:
        return FAKE.uploads.get(g[node]["inputs"]["image"])

    removed = t is not None and (
        t["sample"]["inputs"]["denoise"] == 1.0 and "dd" not in t
        and t["pos"]["inputs"]["prompt"] == said
        and upload(t, "load") == upload(t, "start") == shown
        and np.array_equal(np.array(Image.open(io.BytesIO(shown)).convert("RGB")), covered)
        and np.array_equal(np.array(Image.open(io.BytesIO(upload(t, "mask_img")))),
                           F.model_mask(made, grow=P.REDRAW_REACH)))
    holed = o is not None and (o["sample"]["inputs"]["denoise"] == WANT_DENOISE
                               and o["pos"]["inputs"]["prompt"] == F.prompt_for(other))
    done = job_doc(fid)["parts"]["torso"]["status"] == "done"
    # A torso job queued before it was shown what covers it: its record has no `removes`, its in.png
    # is the hole. Resumed after, it runs as it was made.
    FAKE.reset()
    old, old_root = started(["torso"])
    cpu = rgba(R2.get(f"{old_root}/torso.cpu.png"))
    R2.put(f"{old_root}/torso.in.png", png(F.model_input(cpu, made)))
    put_doc(old, lambda d: {**d, "parts": {"torso": {k: x for k, x in d["parts"]["torso"].items()
                                                     if k != "removes"}}})
    ran_old = run_job(old)
    g = FAKE.submitted[0] if FAKE.submitted else None
    kept = g is not None and (
        g["sample"]["inputs"]["denoise"] == WANT_DENOISE
        and g["pos"]["inputs"]["prompt"] == TORSO_SAID + F.KEEP
        and np.array_equal(np.array(Image.open(io.BytesIO(upload(g, "start"))).convert("RGB")),
                           F.start_input(cpu, made)))
    named = (len(covers) >= 2 and said.startswith("Remove " + F.said_covers(covers) + " in front of")
             and F.prompt_for("torso", remove=True).startswith("Remove the arms, hands or fingers")
             and "the leg" in F.prompt_for("torso", remove=True, covers=["upper_arm_l", "shin_l", "thigh_l"]))
    return (check("the torso's pass is shown what covers it (its in.png, the arm as the frame shows it), "
                  "started from it, told to remove it and redrawn there from pure noise (1.0, no "
                  "Differential Diffusion), its noise mask reaching REDRAW_REACH px into its own pixels "
                  "(the occluder's outline round the hole)", ran and removed and done,
                  t and (t["sample"]["inputs"]["denoise"], t["pos"]["inputs"]["prompt"][:60]))
            & check("…told by name what covers it (`covers`), a leg too; the kinds it may be when none "
                    "is named", named, said[:80])
            & check("…every other part's pass keeps its hole at 0.75", holed,
                    o and o["sample"]["inputs"]["denoise"])
            & check("…and a torso job made before runs as it was made: the hole, 0.75, #2041's words",
                    ran_old and kept, g and g["sample"]["inputs"]["denoise"]))


def g_kept() -> bool:
    # The owner's NellyRigtest torso (frames 80 and 77, High detail, serverless, 2026-12-04/07): three
    # passes of four drew the arm across the chest and the hand at the collar back as they were shown
    # them. The fake model's "echo" answers what it was shown: everything kept.
    made = made_mask("torso")
    seen = MADE["seen"]["torso"]
    cpu = MADE["images"]["torso"]
    flat = cpu.copy()
    flat[made, :3] = PAINT
    noisy = np.clip(seen[..., :3].astype(np.float32)
                    + np.random.default_rng(3).normal(0, 8, seen[..., :3].shape), 0, 255)
    white = F.blended(cpu, made, np.full(cpu.shape[:2] + (3,), 255.0, np.float32), True)
    measured = {"seen": F.kept_of(seen, seen, made), "noisy": F.kept_of(noisy, seen, made),
                "flat": F.kept_of(flat, seen, made), "cpu fill": F.kept_of(cpu, seen, made),
                "ended white": F.ended_of(cpu, white, made), "ended flat": F.ended_of(cpu, flat, made)}
    unit = (measured["seen"] > 0.99 and measured["noisy"] > F.KEPT_MAX and measured["flat"] == 0.0
            and measured["cpu fill"] < F.KEPT_MAX and measured["ended white"] > 0.99
            and measured["ended flat"] == 0.0)

    def passes(mode: str, parts=("torso",), drop_seen: bool = False):
        FAKE.reset(modes={f"_{n}": mode for n in parts})
        fid, root = started(list(parts))
        if drop_seen:
            R2.delete(f"{root}/torso.seen.png")
        ran = run_job(fid)
        seeds = [g["sample"]["inputs"]["seed"] for g in FAKE.submitted]
        return ran, job_doc(fid)["parts"], root, seeds

    ran_a, always, root_a, seeds_a = passes("echo")
    rec = always["torso"]
    failed = (ran_a and rec["status"] == "failed" and len(seeds_a) == WANT_TRIES
              and len(set(seeds_a)) == WANT_TRIES and len(rec.get("kept") or []) == WANT_TRIES
              and all(k > F.KEPT_MAX for k in rec["kept"]) and R2.get(f"{root_a}/torso.gpu.png") is None
              and F.said_covers(rec.get("covers") or []) in (rec.get("error") or "")
              and "CPU fill" in (rec.get("error") or ""))
    ran_b, once, root_b, seeds_b = passes("echo1")
    rec_b = once["torso"]
    second = (ran_b and rec_b["status"] == "done" and len(seeds_b) == 2 and seeds_b[0] != seeds_b[1]
              and len(rec_b.get("kept") or []) == 2 and rec_b["kept"][0] > F.KEPT_MAX >= rec_b["kept"][1]
              and R2.get(f"{root_b}/torso.gpu.png") is not None)
    ran_c, old, _, seeds_c = passes("echo", drop_seen=True)
    taken = ran_c and old["torso"]["status"] == "done" and len(seeds_c) == 1 and "kept" not in old["torso"]
    ran_d, holed, _, seeds_d = passes("echo", parts=(HOLED,))
    alone = ran_d and holed[HOLED]["status"] == "done" and len(seeds_d) == 1
    ran_e, painted, root_e, seeds_e = passes("white")
    rec_e = painted["torso"]
    gpu_e = R2.get(f"{root_e}/torso.gpu.png")
    ended = (ran_e and rec_e["status"] == "done" and len(seeds_e) == WANT_TRIES
             and all(e > F.ENDED_MAX for e in rec_e.get("ended") or [0]) and rec_e.get("best") == 0
             and gpu_e is not None and np.array_equal(rgba(gpu_e)[made], cpu[made]))
    ran_f, then, root_f, seeds_f = passes("white1")
    rec_f = then["torso"]
    gpu_f = R2.get(f"{root_f}/torso.gpu.png")
    fuller = (ran_f and rec_f["status"] == "done" and len(seeds_f) == 2 and rec_f.get("best") == 1
              and (rec_f.get("ended") or [0])[0] > F.ENDED_MAX >= (rec_f.get("ended") or [0, 1])[-1]
              and gpu_f is not None
              and float(np.abs(rgba(gpu_f)[made][:, :3].astype(np.int16) - PAINT).max()) <= 2)
    return (check("what a remove pass kept of what covers the part is measured: all of it for what it was "
                  "shown (noise and all), none for one colour, little for the CPU fill; and what it left "
                  "as the canvas, all of it for white painted in from round the part", unit,
                  {k: round(v, 3) for k, v in measured.items()})
            & check("a torso pass that draws back what covers it is made again from another seed, "
                    "REMOVE_TRIES passes in all, then fails naming what it drew back: the CPU fill "
                    "stays", failed, (rec["status"], seeds_a, rec.get("kept"), (rec.get("error") or "")[:80]))
            & check("…one that removes it on another seed is taken, each pass's measure kept", second,
                    (rec_b["status"], seeds_b, rec_b.get("kept")))
            & check("…one that paints the background where the part goes on (the white it is shown on) "
                    "is made again too, and a fuller one taken", fuller,
                    (rec_f["status"], seeds_f, rec_f.get("ended"), rec_f.get("best")))
            & check("…but past REMOVE_TRIES the best pass that removed it is taken, what it left the "
                    "CPU fill: never worse than no redraw", ended,
                    (rec_e["status"], seeds_e, rec_e.get("ended"), rec_e.get("best")))
            & check("…a job made before it kept the part as the frame shows it is taken as it comes",
                    taken, (old["torso"]["status"], seeds_c))
            & check("…and a part shown a hole is never made again", alone, (holed[HOLED]["status"], seeds_d)))


def uploaded_rgb(name: str) -> np.ndarray | None:
    """A picture a pass uploaded to the fake ComfyUI, RGB, or None."""
    got = FAKE.uploads.get(name)
    return np.array(Image.open(io.BytesIO(got)).convert("RGB")) if got else None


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
        g = next((g for g in FAKE.submitted if g["save"]["inputs"]["filename_prefix"] == f"ftr_{fid}_{n}"), None)
        if after is None or g is None:
            kept = False
            continue
        made = made_mask(n)
        far = ~near(made, P.REDRAW_REACH)
        kept &= (np.array_equal(after[..., 3], cpu[..., 3])
                 and np.array_equal(after[far], cpu[far])
                 and np.array_equal(after, AFTER_OF(cpu, made, FAKE.result(g, FAKE.uploads), F.removes(n)))
                 and float(np.abs(after[made][:, :3].astype(np.int16) - PAINT).max()) <= 2)
    sent = {n: (uploaded_rgb(f"ftr_{fid}_{n}.png"), uploaded_rgb(f"ftr_{fid}_{n}_start.png")) for n in (A, B)}
    both = all(
        shown is not None and start is not None
        and np.array_equal(shown, np.array(Image.open(io.BytesIO(R2.get(f"{root}/{n}.in.png"))).convert("RGB")))
        and np.array_equal(start, shown if F.removes(n)
                           else F.start_input(rgba(R2.get(f"{root}/{n}.cpu.png")), made_mask(n)))
        for n, (shown, start) in sent.items())
    gone = R2.get(F._pointer(PREFIX, fid)) is None
    return (check("each part's pass runs once on a ComfyUI over HTTP, under the fill's own names",
                  ran and done and once, (ran, {n: doc["parts"][n].get("error") for n in (A, B)}))
            & check("… shown its in.png (the hole) and started from the part CPU-filled (the torso: from "
                    "its in.png, what covers it)", both)
            & check("the redraw goes into the made pixels, blended into the frame's own pixels round "
                    "them (`after_of` of what the model answered): the own pixels farther than "
                    "REDRAW_REACH and the silhouette are the canvas's", kept)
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
        ref = hand_pass(http, root, A, prefix)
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


def hand_pass(http, root: str, part: str, prefix: str) -> dict:
    """Part `part`'s Standard pass submitted by hand as `_pass` makes it: its graph and three pictures."""
    made = made_mask(part)
    g = F.graph(f"{prefix}.png", f"{prefix}_start.png", f"{prefix}_mask.png", F.prompt_for(part), 1,
                http.models(), prefix)
    return http.submit(g, {
        f"{prefix}.png": R2.get(f"{root}/{part}.in.png"),
        f"{prefix}_start.png": png(F.start_input(rgba(R2.get(f"{root}/{part}.cpu.png")), made)),
        f"{prefix}_mask.png": png(F.model_mask(made).astype(np.uint8))})


def submit_by_hand(fid: str, root: str, part: str, *, at: float | None = None) -> str:
    """Part `part` of job `fid` submitted as a container would have before it went: its prompt id."""
    http = F.transport_for({"transport": "http", "user": ""})
    prefix = f"ftr_{fid}_{part}"
    ref = hand_pass(http, root, part, prefix)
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
    fid, root = started([A], run_on="serverless")
    run_job(fid)
    d = job_doc(fid)
    body = FAKE.submitted[0] if FAKE.submitted else {"input": {}}
    g = body["input"].get("workflow") or {}
    names = {n["inputs"]["image"] for n in g.values() if n["class_type"] == "LoadImage"}
    imgs = {im["name"]: base64.b64decode(im["image"]) for im in body["input"].get("images") or []}
    carried = (set(imgs) == names and len(names) == 3
               and imgs.get(f"ftr_{fid}_{A}.png") == R2.get(f"{root}/{A}.in.png"))
    biggest = max((len(json.dumps(b)) for b in FAKE.submitted), default=0)
    done = (d["parts"][A]["status"] == "done" and R2.get(f"{root}/{A}.gpu.png") is not None
            and (d["parts"][A].get("usage") or {}).get("seconds") == 6.0)
    FAKE.reset(modes={A: "fail"})
    fid, _ = started([A], run_on="serverless")
    run_job(fid)
    d = job_doc(fid)
    failed = d["parts"][A]["status"] == "failed" and "FAILED" in d["parts"][A]["error"]
    FAKE.reset(modes={A: "nofile"})
    fid, _ = started([A], run_on="serverless")
    run_job(fid)
    nofile = job_doc(fid)["parts"][A]
    named = (nofile["status"] == "failed"
             and "has no qwen_image_edit_2509_fp8_e4m3fn.safetensors (unet_name)" in nofile.get("error", ""))
    real = F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS
    F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = 0.0, 1.0
    try:
        FAKE.reset(modes={A: "flaky404"})
        fid, _ = started([A], run_on="serverless")
        run_job(fid)
        flaky = job_doc(fid)["parts"][A]["status"] == "done" and len(FAKE.submitted) == 1
        F.LOST_RECHECK_SECONDS = 0.05
        FAKE.reset(modes={A: "forget"})
        fid, _ = started([A], run_on="serverless")
        run_job(fid)
        gone = (job_doc(fid)["parts"][A]["status"] == "failed" and len(FAKE.submitted) == 2
                and "rp1" in FAKE.cancelled)
    finally:
        F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = real
    return (check("on RunPod the job body carries the graph and its three images by the graph's names",
                  carried)
            & check(f"a job body is under RunPod's 10 MB /run cap ({biggest / 1e6:.2f} MB)",
                    0 < biggest < RUNPOD_RUN_CAP, biggest)
            & check("a finished job's picture is kept with the time RunPod billed", done, d["parts"][A])
            & check("a failed RunPod job fails its part", failed)
            & check("one a worker refused for a model file it lacks names the file (2026-12-02: the "
                    "stored error was cut before it)", named, nofile.get("error"))
            & check("a job RunPod 404s for a moment is read again, not paid for twice", flaky)
            & check("one it stops knowing is cancelled there before it is sent again", gone,
                    FAKE.cancelled))


GPT_SIZES = ((1024, 1024), (1024, 1536), (1536, 1024))


def gpt_box(w: int, h: int) -> tuple[tuple[int, int], tuple[int, int, int, int]]:
    """Where a w × h picture belongs in a GPT Image request: the size nearest its shape, it centred and
    scaled to fit."""
    W, H = min(GPT_SIZES, key=lambda s: abs(np.log(s[0] / s[1]) - np.log(w / h)))
    k = min(W / w, H / h)
    sw, sh = round(w * k), round(h * k)
    return (W, H), ((W - sw) // 2, (H - sh) // 2, sw, sh)


def gpt_sent(edit: dict, root: str, part: str) -> bool:
    """One edit request as GPT Image takes it: OPENAI_MODEL at OPENAI_QUALITY, the pass's own words
    then where to draw (the mask) and to keep the frame's rim light, the pass's picture (`<part>.in.png`) centred in the size nearest its shape on
    white, and a mask that size, transparent over the part's made pixels and the reach round them."""
    shown = np.array(Image.open(io.BytesIO(R2.get(f"{root}/{part}.in.png"))).convert("RGB"))
    h, w = shown.shape[:2]
    (W, H), (x, y, sw, sh) = gpt_box(w, h)
    img = np.array(Image.open(io.BytesIO(edit["image"])).convert("RGB"))
    mask = np.array(Image.open(io.BytesIO(edit["mask"])))
    if img.shape[:2] != (H, W) or mask.shape != (H, W, 4) or edit.get("size") != f"{W}x{H}".encode():
        return False
    inside = np.zeros((H, W), bool)
    inside[y:y + sh, x:x + sw] = True
    back = cv2.resize(img[y:y + sh, x:x + sw], (w, h), interpolation=cv2.INTER_AREA)
    cpu = rgba(R2.get(f"{root}/{part}.cpu.png"))
    clear = cv2.resize((mask[y:y + sh, x:x + sw, 3] == 0).astype(np.uint8), (cpu.shape[1], cpu.shape[0]),
                       interpolation=cv2.INTER_NEAREST) > 0
    made = made_mask(part)
    reach = F.reach_of(F.removes(part))
    doc_part = job_doc_of(root)["parts"][part]
    words = F.prompt_for(part, "standard", doc_part.get("hides") or (), bool(doc_part.get("removes")),
                         doc_part.get("covers") or ()).encode()
    said = edit.get("prompt", b"")
    asked = said[len(words):].lower() if said.startswith(words) else b""
    return (edit.get("model") == F.OPENAI_MODEL.encode() and edit.get("quality") == F.OPENAI_QUALITY.encode()
            and b"mask" in asked and b"rim light" in asked
            and (img[~inside] == 255).all() and (mask[~inside][:, 3] == 255).all()
            and float(np.abs(back.astype(np.int16) - shown).mean()) < 4
            and (clear & made).sum() >= 0.98 * made.sum()
            and (clear & ~near(made, reach + 3)).sum() <= 0.02 * clear.sum())


def job_doc_of(root: str) -> dict:
    return R2.doc(f"{root}/fill.json")


def g_openai() -> bool:
    """🎨 on OpenAI: the pass the graph states, sent as GPT Image takes it, the answer put back where
    it was drawn; the key from env only, never stored or shown; a busy answer asked again, a refusal
    failing its part, a key OpenAI refuses failing the job before anything is sent, a pass a restart
    lost sent again."""
    FAKE.reset()
    os.environ.pop(F.OPENAI_KEY_ENV)
    try:
        install(CUT_FILES)
        before = len(R2.o)
        F.start({**PLACE, "parts_to_redraw": [HOLED], "seed": 1, "cutEtag": '"cut-1"', "runOn": "openai"},
                prefix=PREFIX, user="u-author", run=False)
        nokey = False
    except ValueError as e:
        nokey = F.OPENAI_KEY_ENV in str(e) and len(R2.o) == before
    finally:
        os.environ[F.OPENAI_KEY_ENV] = OPENAI_TEST_KEY
    fid, root = started([A, HOLED], run_on="openai")
    stored = json.dumps(job_doc(fid))
    picked = (job_doc(fid)["target"] == {"transport": "openai", "runOn": "openai", "model": F.OPENAI_MODEL,
                                         "user": "u-author"}
              and isinstance(F.transport_for(job_doc(fid)["target"]), F.OpenAI) and OPENAI_TEST_KEY not in stored)
    ran = run_job(fid)
    d = job_doc(fid)
    keyed = all(h.get("Authorization") == f"Bearer {OPENAI_TEST_KEY}" for h in FAKE.headers)
    by_part = {n: [e for e in FAKE.edits if e.get("prompt", b"").startswith(F.prompt_for(
        n, "standard", d["parts"][n].get("hides") or (), bool(d["parts"][n].get("removes")),
        d["parts"][n].get("covers") or ()).encode())] for n in (A, HOLED)}
    sent = all(len(by_part[n]) == 1 and gpt_sent(by_part[n][0], root, n) for n in (A, HOLED))
    landed = ran and d["status"] == "done"
    for n in (A, HOLED):
        cpu = rgba(R2.get(f"{root}/{n}.cpu.png"))
        got = R2.get(f"{root}/{n}.gpu.png")
        if d["parts"][n]["status"] != "done" or got is None:
            landed = False
            continue
        after, made = rgba(got), made_mask(n)
        far = ~near(made, P.REDRAW_REACH)
        diff = np.abs(after[made][:, :3].astype(np.int16) - PAINT).max(axis=1)
        landed &= (np.array_equal(after[..., 3], cpu[..., 3]) and np.array_equal(after[far], cpu[far])
                   and float(np.percentile(diff, 99)) <= 4)
    try:
        F.OpenAI().models(F.SAM_FILES, F.SAM_NODE)
        nosam = False
    except F.Missing:
        nosam = True
    billed = all((d["parts"][n].get("usage") or {}).get("inputTokens") == 1200
                 and (d["parts"][n].get("usage") or {}).get("outputTokens") == 1500 for n in (A, HOLED))
    FAKE.reset()
    FAKE.openai_busy = 1
    fid, _ = started([HOLED], run_on="openai")
    run_job(fid)
    busy = job_doc(fid)["parts"][HOLED]["status"] == "done" and len(FAKE.edits) == 2
    FAKE.reset()
    FAKE.openai_mode = "refuse"
    fid, _ = started([HOLED], run_on="openai")
    run_job(fid)
    rec = job_doc(fid)["parts"][HOLED]
    refused = rec["status"] == "failed" and "safety system" in rec.get("error", "")
    wrong = "sk-wrong-key-not-real"
    os.environ[F.OPENAI_KEY_ENV] = wrong
    try:
        FAKE.reset()
        fid, _ = started([A, HOLED], run_on="openai")
        run_job(fid)
        d = job_doc(fid)
        badkey = (not FAKE.edits and all(d["parts"][n]["status"] == "failed"
                                         and F.OPENAI_KEY_ENV in d["parts"][n].get("error", "")
                                         for n in (A, HOLED))
                  and "wrong-key" not in json.dumps(d))
    finally:
        os.environ[F.OPENAI_KEY_ENV] = OPENAI_TEST_KEY
    real = F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS
    F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = 0.0, 0.05
    try:
        FAKE.reset()
        fid, _ = started([HOLED], run_on="openai")
        put_doc(fid, lambda d: {**d, "parts": {HOLED: {**d["parts"][HOLED], "status": "submitted",
                                                       "ref": {"openai": "gone", "prefix": "x"},
                                                       "submittedAt": time.time() - 120, "attempts": 1}}})
        run_job(fid)
        rec = job_doc(fid)["parts"][HOLED]
        resent = rec["status"] == "done" and rec["attempts"] == 2 and len(FAKE.edits) == 1
    finally:
        F.LOST_GRACE_SECONDS, F.LOST_RECHECK_SECONDS = real
    return (check("🎨 on OpenAI is refused before anything is made when atlas-tool has no key, naming "
                  f"{F.OPENAI_KEY_ENV}", nokey)
            & check("… its job records OpenAI and the model, never the key", picked, job_doc(fid)["target"])
            & check("each part's pass is sent once: OPENAI_MODEL at OPENAI_QUALITY, its own words and "
                    "OPENAI_ASK, its picture centred in the GPT size nearest its shape on white, the mask "
                    "transparent over its made pixels and their reach", ran and sent and keyed)
            & check("… the answer goes back where it was drawn: into the made pixels, the own pixels "
                    "farther than REDRAW_REACH and the silhouette the canvas's", landed)
            & check("… OpenAI's tokens are kept with the part", billed)
            & check("… it has no SAM to offer: the torso's pass runs unchecked at once, not after "
                    "MODEL_TRIES asks", nosam)
            & check("a busy answer (429) is asked again, not failed", busy)
            & check("a refusal fails its part with OpenAI's words, the CPU fill kept", refused, rec)
            & check("a key OpenAI refuses fails the job before any picture is sent, naming the env var, "
                    "the key nowhere in fill.json", badkey)
            & check("a pass a restart lost is sent again once", resent))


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
    far = ~near(m, P.REDRAW_REACH)
    blend = ~m & ~far & (after[..., :3] != MADE["images"][A][..., :3]).any(axis=2)
    put_on = (taken == {A: fid, B: fid} and np.array_equal(made["images"][A], after)
              and bool(blend.any()) and np.array_equal(made["images"][A][far], MADE["images"][A][far])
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
    today = nudged["images"][A][own & far].copy()
    rounding = (P.take_redraws(nudged, v, CUT_ROOT, R2.get) == {A: fid, B: fid}
                and np.array_equal(nudged["images"][A][own & far], today)
                and np.array_equal(nudged["images"][A][blend][:, :3], after[blend][:, :3]))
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
    return (check("a redraw taken goes on its part in its made pixels and the frame's own pixels it was "
                  "blended into round them (else the seam is back in the rig), no farther",
                  put_on, int(blend.sum()))
            & check("one made on another canvas keeps the CPU fill and says it is stale", stale)
            & check("one that is gone keeps the CPU fill and says so", missing)
            & check("rounding alone does not make a redraw stale, and the frame's own pixels past the "
                    "blend are today's", rounding)
            & check("a sliver made only now keeps the CPU fill there, the redraw elsewhere", sliver_kept)
            & check("a touch-up that changes which pixels are made makes the redraw stale",
                    relabel_stale, int(core.sum()))
            & check("the sheet ships the redraw taken, and its stamp says which", shipped))


def g_target() -> bool:
    pod, local = F.target_of("serverless", "u1"), F.target_of("local", "u1")
    picked = (pod["transport"] == "serverless" and local["transport"] == "http"
              and isinstance(F.transport_for(pod), F.Serverless))
    try:
        F.target_of("pod", "u1")
        unknown = False
    except ValueError as e:
        unknown = "runOn" in str(e)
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
    return (check("the Rigger's pick is serverless or a ComfyUI over HTTP; anything else is refused",
                  picked and unknown)
            & check("an HTTP job goes to the author's own ComfyUI with their token, never the shared one",
                    routed)
            & check("with no ComfyUI address it says so", nowhere))


def g_pod() -> bool:
    """🎨 on an R&D pod: the first pod RunPod reports running whose ComfyUI answers on a GPU, by id;
    none running refuses the job before anything is made; the pod is sent no Cloudflare token; a pod
    stopped before the job runs fails its parts, which keep their CPU fill."""
    import runpod_control

    pods: list[dict] = []
    undo = [patched(runpod_control, "running_pods", lambda: list(pods)),
            patched(runpod_control, "proxy_urls", lambda pid: [FAKE.base] if pid == "pod-gpu" and pods else [])]
    try:
        FAKE.reset()
        install(CUT_FILES)
        before = R2.n
        try:
            F.start({**PLACE, "parts_to_redraw": [A], "runOn": "rndPod"}, prefix=PREFIX, user="u", run=False)
            none = False
        except ValueError as e:
            none = "/comfyui" in str(e) and R2.n == before
        pods[:] = [{"id": "pod-gpu", "name": "RTX PRO 4500", "url": FAKE.base, "urls": [FAKE.base]}]
        FAKE.device = "cpu"
        try:
            F.start({**PLACE, "parts_to_redraw": [A], "runOn": "rndPod"}, prefix=PREFIX, user="u", run=False)
            cpu = False
        except ValueError:
            cpu = R2.n == before
        FAKE.reset()
        FAKE.headers.clear()
        fid, root = started([A], run_on="rndPod")
        target = job_doc(fid)["target"]
        run_job(fid)
        d = job_doc(fid)
        ran = (target == {"transport": "http", "runOn": "rndPod", "pod": "pod-gpu", "user": "u-author"}
               and d["parts"][A]["status"] == "done" and R2.get(f"{root}/{A}.gpu.png") is not None
               and bool(FAKE.prompts))
        tokenless = bool(FAKE.headers) and not any(
            k.lower().startswith("cf-access") for h in FAKE.headers for k in h)
        agent = all(h.get("User-Agent") == comfy.USER_AGENT for h in FAKE.headers)
        fid, _ = started([A], run_on="rndPod")
        pods.clear()
        run_job(fid)
        stopped = job_doc(fid)["parts"][A]
        gone = stopped["status"] == "failed" and "not answering" in (stopped.get("error") or "")
    finally:
        for u in undo:
            u()
    return (check("with no R&D pod running, 🎨 on a pod is refused naming the ComfyUI page, nothing made",
                  none)
            & check("a running pod whose ComfyUI has no GPU is not taken for one", cpu)
            & check("🎨 on a pod runs there, the pod recorded by its id", ran, target)
            & check("an R&D pod is sent no Cloudflare Access token, only our User-Agent", tokenless and agent,
                    [sorted(h) for h in FAKE.headers[:2]])
            & check("a pod stopped before the job runs fails its parts (they keep their CPU fill)", gone,
                    stopped))


def g_refused() -> bool:
    install(CUT_FILES)

    def refused(payload: dict, needle: str) -> bool:
        try:
            F.start({**payload, "runOn": "local"}, prefix=PREFIX, user="u", run=False)
            return False
        except ValueError as e:
            return needle.lower() in str(e).lower()

    first = check("a part not made from the cut, none named, a bad seed and a bad placement are "
                  "refused, saying why",
                  refused({**PLACE, "parts_to_redraw": ["tail"]}, "tail")
                  and refused({**PLACE, "parts_to_redraw": []}, "parts_to_redraw")
                  and refused({**PLACE, "seed": "x"}, "seed")
                  and refused({**PLACE, "scale": 0}, "scale"))
    # The owner's NellyRigtest frame 80 (2026-12-11): ↻ on a part that hid nothing since a re-cut was
    # an error every time ("Nothing in this cut hides enough to redraw").
    idle = [n for n in MADE["images"] if made_mask(n).sum() < F.MIN_MADE]
    held = set(R2.o)
    try:
        none = F.start({**PLACE, "runOn": "local", "parts_to_redraw": idle}, prefix=PREFIX, user="u",
                       run=False)
    except ValueError as e:
        none = {"error": str(e)}
    # Only the job's own keys: a lease another guard's job still renews may land meanwhile.
    stored = sorted(k for k in set(R2.o) - held if k.startswith(f"{CUT_ROOT}/fill/") or "/_jobs/rigfill/" in k)
    mixed = F.start({**PLACE, "runOn": "local", "parts_to_redraw": [*idle, A]}, prefix=PREFIX, user="u",
                    run=False)
    return (first
            & check("a redraw of parts that hide nothing (or a seam the CPU fill paints) queues nothing "
                    "and stores nothing, saying why per part: no error",
                    len(idle) >= 2 and none.get("fill", "") is None and set(none.get("skipped") or {}) == set(idle)
                    and not stored, (idle, none, stored, sorted(set(R2.o) - held)))
            & check("…and one that names them with a part that hides enough redraws that part, the "
                    "others left on their CPU fill, said",
                    set(mixed["parts"]) == {A} and set(mixed["skipped"]) == set(idle),
                    (sorted(mixed["parts"]), mixed["skipped"]))
            & check("a second redraw of a cut is refused while one runs (two tabs, a retry: paid once)",
                    refused({**PLACE, "parts_to_redraw": [B]}, "still running")))


def g_route() -> bool:
    """The route queues 🎨 where the request says, RunPod serverless when it names nowhere — even in a
    project whose ⚙ Run generation on (the Atlas Maker's) is "My computer"."""
    from types import SimpleNamespace

    import ui_server as u

    def queued(extra: dict) -> dict:
        install({**CUT_FILES, f"{PREFIX}/atlas_config.json": json.dumps({"run_on": "local"}).encode()})
        undo = [patched(u, "_project_r2_prefix", lambda: PREFIX), patched(F, "adopt", lambda *a, **kw: "held")]
        try:
            return u.Handler._rig_frame_fill(SimpleNamespace(_user_id="u-author"), json.dumps(
                {**PLACE, "parts_to_redraw": [A], "seed": 1, "cutEtag": '"cut-1"', **extra}))
        finally:
            for f in undo:
                f()

    plain, mine, bad = queued({}), queued({"runOn": "local"}), queued({"runOn": "elsewhere"})
    return (check("🎨 runs on RunPod serverless unless the request names another place, whatever the "
                  "project's Run generation on says",
                  (plain.get("fill") or {}).get("target", {}).get("transport") == "serverless"
                  and (mine.get("fill") or {}).get("target", {}).get("runOn") == "local", plain)
            & check("… a place it does not know is refused", "runOn" in (bad.get("error") or ""), bad)
            & check("… routed per user like a render", u._rig_fill().user_comfy_env is u.resolve_user_comfy_env))


# --- High detail: crop and stitch, detail matching, the seam ------------------------------------


def textured(h: int, w: int, seed: int, grain: float) -> np.ndarray:
    """Painted-looking RGB: soft shapes, line work and `grain` of fine noise."""
    rng = np.random.default_rng(seed)
    base = cv2.GaussianBlur(rng.uniform(40, 220, (h // 16 + 1, w // 16 + 1, 3)).astype(np.float32), (0, 0), 1.0)
    rgb = cv2.resize(base, (w, h), interpolation=cv2.INTER_CUBIC)
    for _ in range(max(4, (h * w) // 40000)):
        p = rng.integers(0, [w, h, w, h])
        cv2.line(rgb, (int(p[0]), int(p[1])), (int(p[2]), int(p[3])), (20, 20, 30), 2, cv2.LINE_AA)
    rgb += cv2.GaussianBlur(rng.normal(0, grain, (h, w)).astype(np.float32), (0, 0), 0.6)[..., None]
    return np.clip(rgb, 0, 255).astype(np.uint8)


def opaque(rgb: np.ndarray) -> np.ndarray:
    a = np.zeros(rgb.shape[:2], np.uint8)
    h, w = a.shape
    cv2.ellipse(a, (w // 2, h // 2), (w // 2 - 4, h // 2 - 4), 0, 0, 360, 255, -1)
    return np.dstack([rgb, a])


# A torso far longer than the model's 1024: Standard scales it down, High detail must not.
LH, LW = 1400, 1100
LARGE = opaque(textured(LH, LW, 11, 6.0))
LARGE_MADE = np.zeros((LH, LW), np.uint8)
cv2.line(LARGE_MADE, (260, 200), (360, 1000), 1, 70)
cv2.line(LARGE_MADE, (840, 200), (740, 1000), 1, 70)
cv2.circle(LARGE_MADE, (550, 1250), 30, 1, -1)
LARGE_MADE = LARGE_MADE.astype(bool) & (LARGE[..., 3] == 255)


def hf_energy(rgb: np.ndarray, where: np.ndarray) -> float:
    return F.detail_of(rgb.astype(np.float32), where)[0]


def g_crops() -> bool:
    cases = [(n, MADE["images"][n], made_mask(n)) for n in (A, B)] + [("large", LARGE, LARGE_MADE)]
    whole, covered, bounded, exact = True, True, True, {}
    seen = {}
    for name, img, m in cases:
        crops = F.plan_crops(m)
        h, w = m.shape
        wsum = np.zeros((h, w), np.float32)
        for c in crops:
            x0, y0, x1, y1 = c["box"]
            k = c["size"][0] / (x1 - x0)
            whole &= (k == int(k) and 1 <= k <= F.MAX_UP and c["size"][1] == (y1 - y0) * k
                      and c["size"][0] % 16 == 0 and c["size"][1] % 16 == 0)
            tx0, ty0, tx1, ty1 = c["take"]
            bounded &= (0 <= tx0 < tx1 <= w and 0 <= ty0 < ty1 <= h and max(tx1 - tx0, ty1 - ty0) <= F.TILE
                        and x0 <= tx0 and y0 <= ty0 and tx1 <= x1 and ty1 <= y1
                        and max(c["size"]) <= F.MAX_SIDE + 16 and c["size"][0] * c["size"][1] <= F.MAX_AREA)
            at, wt = F.crop_weight(c, h, w)
            wsum[at] += wt
        covered &= bool(m.any()) and float(wsum[m].min()) >= 1 - 1e-6 and len(crops) <= F.MAX_PASSES
        pics = [F.crop_start(img, m, c) for c in crops]
        back = F.stitched(img, crops, pics)
        exact[name] = round(float(np.abs(back - F.on_white(img, m))[m].mean()), 3)
        seen[name] = [(c["box"], c["size"]) for c in crops]
    apart = np.zeros((600, 600), bool)
    apart[100:112, 100:112] = apart[100:112, 180:192] = True
    two = F.plan_crops(apart)
    owners = np.zeros(apart.shape, np.int32)
    for c in two:
        at, wt = F.crop_weight(c, 600, 600)
        owners[at] += wt > 0
    alone = len(two) == 2 and int(owners[apart].max()) == 1 and all(
        apart[max(0, c["box"][1]):c["box"][3], max(0, c["box"][0]):c["box"][2]].sum() > apart[
            c["take"][1]:c["take"][3], c["take"][0]:c["take"][2]].sum() for c in two)
    one = F.sized((0, 0, 1000, 900), 1000, 900)
    flat_made = np.ones((900, 1000), bool)
    at_one = LARGE[:900, :1000]
    exact["1x"] = round(float(np.abs(F.stitched(at_one, [one], [F.crop_start(at_one, flat_made, one)])
                                     - F.on_white(at_one, flat_made)).max()), 3) if one["size"] == [1008, 912] else -1
    core = cv2.erode(LARGE_MADE.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    own = hf_energy(LARGE[..., :3], core)
    std = F.after_of(LARGE, LARGE_MADE, png(F.start_input(LARGE, LARGE_MADE)))
    crops = F.plan_crops(LARGE_MADE)
    det = F.stitched(LARGE, crops, [F.crop_start(LARGE, LARGE_MADE, c) for c in crops])
    kept = (round(hf_energy(std[..., :3], core) / own, 2), round(hf_energy(det, core) / own, 2))
    return (check("High detail cuts a padded crop round each hidden area: every made pixel fully "
                  "covered (overlapping crops add to one), at most MAX_PASSES passes",
                  covered, seen)
            & check("… each crop scaled up a whole number of times, 1 to MAX_UP, its model sides "
                    "multiples of 16 and within Qwen-Image's sizes, shown more of the part than it is "
                    "stitched into, stitched into no more than a tile", whole and bounded, seen)
            & check("… two hidden areas apart are two crops, each shown the other's area as context but "
                    "stitched into its own alone (two drawings are never averaged into a blur)", alone,
                    [(c["take"], c["box"]) for c in two])
            & check("… and a model that answers its start picture stitches back where it was cut "
                    "from (exactly, at 1×)", exact["1x"] == 0 and max(exact.values()) < 2.0, exact)
            & check("the made area is redrawn at the part's own resolution or more: a 1400 px torso "
                    "keeps its fine detail through High detail, and loses it through Standard's 1024",
                    kept[1] >= 0.85 and kept[1] - kept[0] >= 0.1, kept))


def g_match() -> bool:
    h, w = 320, 320
    tex = opaque(textured(h, w, 5, 8.0))
    op = tex[..., 3] == 255
    m = np.zeros((h, w), bool)
    m[110:210, 110:210] = True
    core = cv2.erode(m.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    ring = (cv2.dilate(m.astype(np.uint8), np.ones((41, 41), np.uint8)).astype(bool) & ~m & op)
    rgb = tex[..., :3].astype(np.float32)
    flat = rgb.copy()
    flat[m] = rgb[m].mean(axis=0)
    want = F.detail_of(rgb, ring, op)
    grained = F.detail_of(F.matched(flat, tex, m, 3), core, op)[1]
    soft = rgb.copy()
    soft[m] = cv2.GaussianBlur(rgb, (0, 0), 1.0)[m]
    out = F.matched(soft, tex, m, 3)
    before, after = F.detail_of(soft, core, op)[0], F.detail_of(out, core, op)[0]
    plain = opaque(np.full((h, w, 3), 180, np.uint8))
    cv2.line(plain, (0, 40), (w, 60), (10, 10, 10, 255), 3)
    pflat = plain[..., :3].astype(np.float32)
    untouched = np.array_equal(F.matched(pflat, plain, m, 3), pflat)
    return (check("a redraw smoother than the art round it is given its grain (flat → within "
                  "0.6–1.4 of the surroundings')", 0.6 * want[1] <= grained <= 1.4 * want[1],
                  (grained, want[1]))
            & check("… a softer one is sharpened to its surroundings' fine detail (0.8–1.2 of it)",
                    0.8 * want[0] <= after <= 1.2 * want[0] and after > 1.5 * before,
                    (before, after, want[0]))
            & check("… one as detailed as the art round it is left as it is, flat art round it gets no "
                    "grain, and nothing off the made pixels changes",
                    np.array_equal(F.matched(rgb, tex, m, 3), rgb) and untouched
                    and np.array_equal(out[~m], soft[~m])))


def g_seam() -> bool:
    # The owner's NellyRigtest head (2026-12-03): pasted onto its made pixels alone, the redraw's edge
    # was a hard line, its light a step off the cheek's, and the hand's outline left round the hole as
    # the head's own pixels was traced round it.
    h, w = 64, 96
    img = np.dstack([np.full((h, w, 3), 100, np.uint8), np.full((h, w), 255, np.uint8)])
    img[:, 90:, 3] = 0
    img[:4, :40, 3] = 128
    m = np.zeros((h, w), bool)
    m[:, 40:90] = True
    hole, rem = F.blend_weight(img, m, False), F.blend_weight(img, m, True)
    row_h = [round(float(x), 2) for x in hole[30, 34:41]]
    row_r = [round(float(x), 2) for x in rem[30, 26:41]]
    want_h = [0.0, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0]
    want_r = [0.0, 0.0, 0.14, 0.29, 0.43, 0.57, 0.71, 0.86] + [1.0] * 7
    soft = img[..., 3] < 255
    # The model's picture 30 levels off the frame's own, an eye drawn dark in it.
    rgb = img[..., :3].astype(np.float32) + 30
    rgb[25:35, 60:70] = 40
    after = F.blended(img, m, rgb, False)
    lum = after[..., :3].astype(np.float32).mean(axis=2)
    step = float(np.abs(np.diff(lum[8:60, 30:46], axis=1)).max())
    # A remove pass: the hand's outline left round the hole (the rim, dark), redrawn by the model.
    lined = img.copy()
    lined[:, 34:40, :3] = 40
    after_r = F.blended(lined, m, rgb, True)
    lum_r = after_r[..., :3].astype(np.float32).mean(axis=2)
    step_r = float(np.abs(np.diff(lum_r[8:60, 22:46], axis=1)).max())
    rim = float(np.abs(lum_r[8:60, 34:46] - 130).max())
    drawn = (np.array_equal(after[m][:, :3], np.rint(rgb[m]).astype(np.uint8))
             and np.array_equal(after_r[m][:, :3], np.rint(rgb[m]).astype(np.uint8)))
    untouched = (np.array_equal(after[:, :35], img[:, :35]) and np.array_equal(after_r[:, :27], lined[:, :27])
                 and np.array_equal(after[..., 3], img[..., 3]) and np.array_equal(after_r[..., 3], lined[..., 3])
                 and np.array_equal(after[soft & ~m], img[soft & ~m]))
    return (check("the redraw is feathered into the frame's own pixels round what it makes: over GROW px "
                  "for a pass shown a hole, past a RIM taken whole to REDRAW_REACH px for one that "
                  "removes what covers the part; never on a soft edge",
                  row_h == want_h and row_r == want_r and not (rem[soft & ~m] > 0).any(), (row_h, row_r))
            & check("… so a redraw 30 levels off the frame's own meets it in steps of a few levels, no "
                    "line at its edge, and what it makes is the model's as drawn (a dark eye kept)",
                    step <= 30 / 5 + 1 and step_r <= 30 / 7 + 1 and drawn, (round(step, 2), round(step_r, 2)))
            & check("… the occluder's outline left round the hole is the model's, not traced", rim <= 1,
                    round(rim, 2))
            & check("… the own pixels farther off and the silhouette stay the canvas's", untouched))


def g_leak() -> bool:
    # The owner's NellyRigtest head (frame 80, High detail, 2026-12-04): shown its part on white, the
    # model painted that white in where a hidden area met the outline — blobs where the sunglasses' arm
    # and lens had been, a white edge down the jaw: 1026 made and 842 blended pixels at 250 or more.
    h, w = 64, 96
    img = np.dstack([np.full((h, w, 3), 100, np.uint8), np.full((h, w), 255, np.uint8)])
    img[:, 90:, 3] = 0
    img[:, 89, 3] = 100
    m = np.zeros((h, w), bool)
    m[10:50, 40:89] = True
    rgb = img[..., :3].astype(np.float32) + 30
    leak, inner, band = np.zeros((h, w), bool), np.zeros((h, w), bool), np.zeros((h, w), bool)
    leak[20:40, 70:89] = True
    inner[25:30, 50:56] = True
    band[50:53, 75:89] = True
    rgb[leak | inner | band] = 252
    out = []
    for remove in (False, True):
        after = F.blended(img, m, rgb, remove)
        rest = m & ~leak & ~inner
        out.append(np.array_equal(after[leak | band], img[leak | band])
                   and bool((after[inner][:, :3] == 252).all()) and bool((after[rest][:, :3] == 130).all()))
    return check("the white a part is shown on, painted in from its outline (made or blended), keeps the "
                 "canvas's pixels; a white the redraw draws inside the part is taken", all(out), out)


def magenta_over(rgb: np.ndarray, img: np.ndarray, where: np.ndarray) -> float:
    """How much more magenta ((R+B)/2 − G) `rgb` has than the canvas `img` in `where`, on average."""
    def mg(x):
        x = x[..., :3].astype(np.float32)
        return (x[..., 0] + x[..., 2]) / 2 - x[..., 1]
    return float((mg(rgb) - mg(img))[where].mean())


def g_cast() -> bool:
    h, w = 96, 96
    img = np.dstack([np.zeros((h, w, 3), np.uint8), np.full((h, w), 255, np.uint8)])
    img[..., :3] = (120, 80, 60)
    img[:, 90:, 3] = 0
    m = np.zeros((h, w), bool)
    m[:, 40:90] = True
    stripes = np.where((np.arange(w) // 4) % 2 == 0, 30, -30).astype(np.float32)[None, :, None]
    clean = np.clip(img[..., :3].astype(np.float32) + stripes * m[..., None], 0, 255)
    cast = clean + np.array([35, -5, 35], np.float32) * m[..., None]
    core = cv2.erode(m.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    out = F.decast(cast, img, m)
    lum = np.abs(out @ np.array([0.299, 0.587, 0.114]) - cast @ np.array([0.299, 0.587, 0.114]))[m].max()
    kept = F.detail_of(out, core)[0] / F.detail_of(cast, core)[0]
    big = np.dstack([np.kron(cast[..., c], np.ones((2, 2))) for c in range(3)])
    crop = {"take": [0, 0, w, h], "box": [0, 0, w, h], "size": [w * 2, h * 2]}
    std = F.after_of(img, m, png(np.clip(np.rint(cast), 0, 255).astype(np.uint8)))
    det = F.detail_after(img, m, [crop], [np.clip(np.rint(big), 0, 255).astype(np.uint8)], 1)
    ends = {"decast": round(magenta_over(out, img, core), 2), "standard": round(magenta_over(std, img, core), 2),
            "detail": round(magenta_over(det, img, core), 2)}
    return (check("what is left of HOLE in a redraw is taken out: its magenta over the CPU fill's is "
                  "back within CAST_MIN, Standard and High detail alike (the owner's shin_r: a fifth of "
                  "its made pixels pink)", all(v <= F.CAST_MIN + 1 for v in ends.values())
                  and magenta_over(cast, img, core) > 30, ends)
            & check("… at the same luminance, every bit of the redraw's drawing kept",
                    lum < 0.5 and kept > 0.97, (round(float(lum), 3), round(kept, 3)))
            & check("… a redraw with no cast and the frame's own pixels are left exactly as they are",
                    np.array_equal(F.decast(clean, img, m), clean) and np.array_equal(out[~m], cast[~m])))


def g_detail() -> bool:
    # Tiles small enough that a part is several passes (walked, then stitched), and model pictures
    # small enough that the fake answers them inside the deadline: the geometry is the same at any size.
    # Three passes or more for a part, or a stitch from the wrong pass's picture is not seen (the
    # outputs kept are all but the last).
    small = {"TILE": 240, "DETAIL_AREA": 240 * 240, "MAX_AREA": 360_000, "MAX_SIDE": 900}
    real = {k: getattr(F, k) for k in small}
    for k, v in small.items():
        setattr(F, k, v)
    try:
        return detail_run()
    finally:
        for k, v in real.items():
            setattr(F, k, v)


def detail_run() -> bool:
    # The torso (it removes what covers it) and a part shown a hole.
    B = HOLED
    FAKE.reset()
    install(CUT_FILES)
    doc = F.start({**PLACE, "runOn": "local", "parts_to_redraw": [A, B], "seed": 7, "cutEtag": '"cut-1"', "quality": "detail"},
                  prefix=PREFIX, user="u-author", run=False)
    fid, root = doc["fill"], F.fill_root(PREFIX, JOB, doc["fill"])
    planned = all(doc["parts"][n]["crops"] == F.plan_crops(made_mask(n))
                  and doc["parts"][n]["passes"] == len(doc["parts"][n]["crops"]) for n in (A, B)
                  ) and max(doc["parts"][n]["passes"] for n in (A, B)) >= 3
    ran = run_job(fid)
    after_doc = job_doc(fid)
    first = R2.get(f"{root}/{A}.gpu.png")
    sent = len(FAKE.submitted)
    # Each crop stitched from its own pass's picture: the fake's answer to what each pass was shown,
    # stitched as the job does. (One colour paints every pass, so where the hidden areas lie alike
    # in each crop, a stitch from the wrong pass would look painted all the same.)
    own = True
    for n, got in ((A, first), (B, R2.get(f"{root}/{B}.gpu.png"))):
        pics = {}
        for g in FAKE.submitted[:sent]:
            mt = re.match(rf"^ftr_{fid}_(.+)_c(\d+)\.png$", g["load"]["inputs"]["image"])
            if mt and mt.group(1) == n:
                pics[int(mt.group(2))] = F.picture(FAKE.result(g, FAKE.uploads))
        crops = after_doc["parts"][n]["crops"]
        if got is None or sorted(pics) != list(range(len(crops))):
            own = False
            continue
        want = F.detail_after(rgba(R2.get(f"{root}/{n}.cpu.png")), made_mask(n), crops,
                              [pics[k] for k in range(len(crops))], int(after_doc["parts"][n]["seed"]),
                              F.removes(n))
        own &= np.array_equal(rgba(got), want)

    def between(d: dict) -> dict:
        # Mid-way through its passes: no verdict on them yet (`kept`, `ended`, `best` are a try's).
        for k in ("kept", "ended", "armed", "best"):
            d["parts"][A].pop(k, None)
        d["parts"][A].update(status="queued", crop=d["parts"][A]["passes"] - 1, ref=None, attempts=0)
        return {**d, "status": "running"}

    put_doc(fid, between)
    R2.delete(f"{root}/{A}.gpu.png")
    resumed = run_job(fid) and len(FAKE.submitted) == sent + 1 and R2.get(f"{root}/{A}.gpu.png") == first
    passes = sum(after_doc["parts"][n]["passes"] for n in (A, B))
    sizes, holed = True, True
    for g in FAKE.submitted[:sent]:
        name = g["load"]["inputs"]["image"]
        mt = re.match(rf"^ftr_{fid}_(.+)_c(\d+)\.png$", name)
        if not mt:
            sizes = False
            continue
        part = mt.group(1)
        crop = after_doc["parts"][part]["crops"][int(mt.group(2))]
        shown = np.array(Image.open(io.BytesIO(FAKE.uploads[name])).convert("RGB"))
        start = uploaded_rgb(g[g["enc"]["inputs"]["pixels"][0]]["inputs"]["image"])
        remove = F.removes(part)
        seen = MADE["seen"][part] if remove else None
        sizes &= (np.array_equal(shown, F.pass_input(MADE["images"][part], made_mask(part), crop, seen))
                  and start is not None
                  and np.array_equal(start, shown if remove
                                     else F.crop_start(MADE["images"][part], made_mask(part), crop)))
        x0, y0, x1, y1 = crop["box"]
        k = crop["size"][0] // (x1 - x0)
        hid = np.kron(F._cut(made_mask(part), crop["box"], False), np.ones((k, k), bool))
        holed &= bool(hid.any()) and not (start[hid] == F.HOLE).all(1).any() and (
            not (shown[hid] == F.HOLE).all(1).any() if remove else bool((shown[hid] == F.HOLE).all()))
    kept, painted = True, True
    for n in (A, B):
        cpu, got = rgba(R2.get(f"{root}/{n}.cpu.png")), R2.get(f"{root}/{n}.gpu.png")
        if got is None:
            kept = painted = False
            continue
        after, made = rgba(got), made_mask(n)
        far = ~near(made, P.REDRAW_REACH)
        kept &= (after.shape == cpu.shape and np.array_equal(after[..., 3], cpu[..., 3])
                 and np.array_equal(after[far], cpu[far]))
        deep = cv2.erode(made.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        to_paint = np.abs(after[deep, :3].astype(int) - PAINT).mean()
        painted &= bool(deep.any()) and to_paint < np.abs(after[deep, :3].astype(int) - cpu[deep, :3]).mean()
    view = F.view(PREFIX, JOB, fid) or {}
    std, _ = started([A])
    try:
        F.start({**PLACE, "runOn": "local", "parts_to_redraw": [B], "quality": "ultra"}, prefix=PREFIX, user="u",
                run=False)
        bad = False
    except ValueError as e:
        bad = "quality" in str(e)
    return (check("High detail plans its crops when it is queued, one pass each, recorded per part",
                  planned, {n: doc["parts"][n].get("passes") for n in (A, B)})
            & check("… each pass runs once on the fake ComfyUI, shown exactly its own crop at its model size",
                    ran and sent == passes and sizes, (sent, passes))
            & check("… each shown what its crop covers one flat HOLE colour, and started from it "
                    "CPU-filled (no HOLE in the start picture); the torso's crops shown and started "
                    "from what covers it", holed)
            & check("… and each crop is stitched from its own pass's picture", own)
            & check("… a part left between its passes goes on from there: only what is left is sent, "
                    "and it is stitched with the pass kept from before", resumed)
            & check("… the crops stitched into the made pixels at the canvas's own size and blended into "
                    "the frame's own round them: the own pixels farther off and the silhouette are the "
                    "canvas's", kept and painted
                    and all(after_doc["parts"][n]["status"] == "done" for n in (A, B)))
            & check("the quality round-trips: queued as High detail, read back as it; Standard by "
                    "default; an unknown one refused", view.get("quality") == "detail"
                    and job_doc(std).get("quality") == "standard" and "crops" not in job_doc(std)["parts"][A]
                    and bad, (view.get("quality"), job_doc(std).get("quality"))))


def g_check() -> bool:
    """`check`: the cut's parts as a redraw would be made on them now, against a redraw's record."""
    install(CUT_FILES)
    P.build = REAL_BUILD
    try:
        doc = F.start({**PLACE, "runOn": "local", "seed": 3, "cutEtag": '"cut-1"'}, prefix=PREFIX, user="u-author",
                      run=False)
        puts = R2.n
        now = F.check({**PLACE, "cutEtag": '"cut-1"'}, prefix=PREFIX)
        wrote = R2.n != puts
        # A touch-up: the left hand's cuff painted onto the forearm behind it, kept.
        lab = np.array(Image.open(PARTS / "labels.png"))
        fore = lab == CUT["names"].index("lower_arm_l")
        cuff = (lab == CUT["names"].index("hand_l")) & cv2.dilate(
            fore.astype(np.uint8), np.ones((13, 13), np.uint8)).astype(bool)
        painted = lab.copy()
        painted[cuff] = CUT["names"].index("lower_arm_l")
        R2.put(f"{CUT_ROOT}/labels.cut.png", png(lab))
        R2.put(f"{CUT_ROOT}/labels.png", png(painted))
        after = F.check({**PLACE, "cutEtag": '"cut-2"'}, prefix=PREFIX)
    finally:
        P.build = cached_build
    parts = now["parts"]

    def shown(rec) -> np.ndarray | None:
        url = rec.get("cpu") or ""
        head = "data:image/png;base64,"
        return rgba(base64.b64decode(url[len(head):])) if url.startswith(head) else None

    recorded = {n: r["canvas"] for n, r in doc["parts"].items()}
    same_print = all(parts[n]["canvas"] == c for n, c in recorded.items())
    props = {p["name"] for p in CUT.get("props") or [] if p.get("take", True)}
    plain = [n for n in MADE["images"] if n not in props and not made_mask(n).any()]
    cpu_ok = plain and all((shown(parts[n]) is not None and np.array_equal(shown(parts[n]), MADE["images"][n]))
                           == (n not in props or bool(made_mask(n).any())) for n in MADE["images"])
    skipped_ok = all(parts[n].get("skipped") == why for n, why in doc["skipped"].items()) and all(
        "skipped" not in parts[n] for n in doc["parts"])
    moved = {n for n in parts if after["parts"][n]["canvas"] != parts[n]["canvas"]}
    hand = after["parts"]["hand_l"]
    return (check("a redraw records the redraw's version and each part's canvas print, as the check "
                  "gives them for the cut it was made on",
                  doc.get("redraw") == now["redraw"] == F.REDRAW_VERSION and len(recorded) >= 2
                  and same_print and set(parts) == set(MADE["images"]), (doc.get("redraw"), now["redraw"]))
            & check("the check shows each part but a prop as its CPU fill now (one that hides nothing "
                    "as it stands), says why 🎨 would skip one as the redraw does, and writes nothing",
                    cpu_ok and skipped_ok and not wrote, plain)
            & check("after a touch-up the touched part's print is not its redraw's (made on an "
                    "earlier cut); the parts it did not change keep theirs",
                    "hand_l" in moved and "torso" not in moved and "head" not in moved
                    and hand["made_px"] > parts["hand_l"]["made_px"], sorted(moved)))


def g_armed() -> bool:
    # NellyRigtest frame 80 (an R&D pod, 2026-12-07): `kept_of` took a pass that kept the forearm folded
    # across the belly (0.15) and one that drew a new sleeve (0.20); SAM 3.1 found the arm in both, and
    # nothing in the clean fronts.
    made, cpu = made_mask("torso"), MADE["images"]["torso"]
    painted = cpu.copy()
    painted[made, :3] = PAINT
    top = made.copy()
    top[top.shape[0] // 2:] = False
    unit = (F.armed_of(cpu, painted, made, made) == 1.0 and F.armed_of(cpu, cpu, made, made) == 0.0
            and abs(F.armed_of(cpu, painted, made, top) - top.sum() / made.sum()) < 1e-9
            and F.armed_of(cpu, painted, made, np.zeros_like(made)) == 0.0)
    marked = np.zeros((8, 8, 4), np.uint8)
    marked[..., 3] = 255
    marked[:4, :, 3] = 0
    got = F.found_of(png(marked))
    read = (F.found_of(png(np.zeros((8, 8, 3), np.uint8))) is None and got is not None
            and bool(got[:4].all()) and not got[4:].any())

    def run(mode: str, parts=("torso",), missing=(), run_on: str = "local"):
        FAKE.reset(modes={f"_{n}": mode for n in parts} if mode else None, missing=missing)
        fid, root = started(list(parts), run_on=run_on)
        ran = run_job(fid)
        sent = [b["input"]["workflow"] if "input" in b else b for b in FAKE.submitted]
        by = {g["save"]["inputs"]["filename_prefix"].rsplit(f"{fid}_", 1)[-1]: g for g in sent}
        return ran, job_doc(fid)["parts"], root, sent, by

    ran_a, a, root_a, sent_a, _ = run("armed")
    rec = a["torso"]
    g = sent_a[0] if sent_a else {}
    words = {g[k]["inputs"]["text"] for k in g if k.startswith("sam_") and k.endswith("_text")}
    wired = (bool(g) and g.get("sam_join", {}).get("inputs", {}).get("image") == ["decode", 0]
             and g["save"]["inputs"]["images"] == ["sam_join", 0] and words == set(WANT_ARM_WORDS)
             and all(g[f"sam_{w}"]["inputs"]["image"] == ["decode", 0]
                     and g[f"sam_{w}"]["inputs"]["threshold"] == WANT_SAM_THRESHOLD for w in WANT_ARM_WORDS)
             and g["sam"]["inputs"]["ckpt_name"] == WANT_SAM_CKPT)
    armed = rec.get("armed") or []
    failed = (ran_a and rec["status"] == "failed" and len(sent_a) == WANT_TRIES and len(armed) == WANT_TRIES
              and all(x is not None and x > WANT_ARM_MAX for x in armed)
              and all(k <= F.KEPT_MAX for k in rec.get("kept") or [1])
              and R2.get(f"{root_a}/torso.gpu.png") is None and "CPU fill" in (rec.get("error") or ""))
    ran_b, b, root_b, sent_b, _ = run("armed1")
    rb = b["torso"]
    second = (ran_b and rb["status"] == "done" and len(sent_b) == 2 and rb.get("best") == 1
              and (rb.get("armed") or [0])[0] > WANT_ARM_MAX >= (rb.get("armed") or [0, 1])[-1]
              and R2.get(f"{root_b}/torso.gpu.png") is not None)
    ran_c, c, _, _, by_c = run("", parts=("torso", "head", HOLED))
    only = (ran_c and "sam_join" in by_c.get("torso", {}) and "head" in by_c and HOLED in by_c
            and "sam_join" not in by_c["head"] and "sam_join" not in by_c[HOLED]
            and c["torso"]["status"] == "done" and c["torso"].get("armed") == [0.0])
    ran_d, d, _, sent_d, _ = run("", missing=(WANT_SAM_CKPT,))
    unchecked = (ran_d and d["torso"]["status"] == "done" and bool(sent_d) and "sam_join" not in sent_d[0]
                 and d["torso"].get("armed") == [None])
    ran_e, e, _, _, _ = run("armed", run_on="serverless")
    re_ = e["torso"]
    serverless = (ran_e and re_["status"] == "failed" and len(re_.get("armed") or []) == WANT_TRIES
                  and all(x is not None and x > WANT_ARM_MAX for x in re_["armed"]))
    FAKE.reset(modes={"_torso": "armed"})
    install(CUT_FILES)
    doc = F.start({**PLACE, "runOn": "local", "parts_to_redraw": ["torso"], "seed": 7, "cutEtag": '"cut-1"',
                   "quality": "detail"}, prefix=PREFIX, user="u-author", run=False)
    ran_f = run_job(doc["fill"])
    rf = job_doc(doc["fill"])["parts"]["torso"]
    detail = (ran_f and rf["status"] == "failed" and len(rf.get("armed") or []) == WANT_TRIES
              and all(x is not None and x > WANT_ARM_MAX for x in rf["armed"]))
    return (check("what a pass drew of what covers the part, as SAM sees it, counts only what it painted: "
                  "what SAM finds over what it left as the CPU fill does not count", unit)
            & check("…read off the picture's alpha (0 where found); a picture with no alpha was not checked",
                    read)
            & check("the torso's pass checks its own decoded picture in the same graph: SAM 3.1 asked for an "
                    "arm and a sleeve, what it finds joined to the saved picture as its alpha", wired,
                    sorted(k for k in g if k.startswith("sam")))
            & check("a torso pass SAM finds an arm or sleeve in is made again, though `kept_of` passes it, "
                    "then fails on the CPU fill", failed, (rec["status"], armed, rec.get("kept")))
            & check("…one that drew none on another seed is taken, each pass's measure kept", second,
                    (rb["status"], rb.get("armed"), rb.get("best")))
            & check("only the torso is checked; the head and a part shown a hole run as before", only,
                    sorted(by_c))
            & check("a target without SAM runs the torso's pass unchecked (taken by `kept_of`)", unchecked,
                    (d["torso"]["status"], d["torso"].get("armed")))
            & check("on RunPod the check runs in the job and its answer is read", serverless,
                    (re_["status"], re_.get("armed")))
            & check("High detail stitches what SAM found in each crop as it stitches the crops", detail,
                    (rf["status"], rf.get("armed")))
            & check("the redraw version is 5: every torso redraw made before shows as out of date",
                    F.REDRAW_VERSION == 5))


GUARDS = {"graph": g_graph, "inputs": g_inputs, "http": g_http, "models": g_models,
          "fallback": g_fallback, "resume": g_resume, "serverless": g_serverless, "take": g_take,
          "target": g_target, "pod": g_pod, "refused": g_refused, "route": g_route, "race": g_race,
          "inflight": g_inflight, "outage": g_outage, "unrecorded": g_unrecorded, "expired": g_expired,
          "deferred": g_deferred, "crops": g_crops, "match": g_match, "seam": g_seam, "cast": g_cast,
          "detail": g_detail, "face": g_face, "remove": g_remove, "kept": g_kept, "check": g_check, "leak": g_leak,
          "armed": g_armed, "openai": g_openai}
t0 = time.time()
for g in GUARDS.values():
    g()
print(f"     guards ran in {time.time() - t0:.1f} s")


# --- mutants: each must turn its guard red -------------------------------------------------------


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


def latent_from_hole(*a, **kw):
    """The latent started from what the edit node is shown (the hole), not the CPU fill."""
    g = real_graph(*a, **kw)
    g["enc"]["inputs"]["pixels"] = ["load", 0]
    return g


def shown_start(*a, **kw):
    """main's graph: the edit node shown the latent's start picture, the CPU fill (the copy the owner saw)."""
    g = real_graph(*a, **kw)
    for n in ("pos", "neg"):
        g[n]["inputs"]["image1"] = ["start", 0]
    return g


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
real_crop_input, real_detail_after, real_start = F.crop_input, F.detail_after, F.start
real_crop_start = F.crop_start
real_decast = F.decast


def darkened_decast(rgb, img, made):
    """The cast taken out by cutting red and blue alone: no magenta, but the drawing darkened."""
    out = real_decast(rgb, img, made)
    out[..., 1] = rgb[..., 1]
    return out
real_crop_weight = F.crop_weight


def one_fitted_crop(made):
    """High detail as one crop of all a part hides, fitted to the model's 1 MP (down for a big part)."""
    ys, xs = np.nonzero(made)
    return [F.fitted((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))]


def shifted_input(img, made, crop):
    return real_crop_input(img, made, {**crop, "box": [b + 2 for b in crop["box"]]})


def shifted_start(img, made, crop):
    return real_crop_start(img, made, {**crop, "box": [b + 2 for b in crop["box"]]})


def flat_graph(*a, **kw):
    g = real_graph(*a, **kw)
    g.pop("dd", None)
    g["sample"]["inputs"].update(model=["norm", 0], denoise=F.DENOISE)
    return g


real_prompt_for = F.prompt_for


real_pass_input = F.pass_input
real_found_at = F.found_at


def found_flipped(blob: bytes):
    im = Image.open(io.BytesIO(blob))
    return np.array(im)[..., 3] >= 128 if im.mode == "RGBA" else None


def main_prompt_for(part: str, quality: str = "standard", hides=(), remove=None, covers=()) -> str:
    if F.kind_of(part) != "head":
        return real_prompt_for(part, quality, (), remove, covers)
    return ("The flat magenta area is where this head is hidden. Paint all of it as the head continuing "
            "there: the same skin, eyes, hair, colours, lighting and shading as round it, so no magenta "
            "is left. Do not draw glasses, a hand or fingers." + F.KEEP
            + (F.DETAIL_ASK if quality == "detail" else ""))


def as_standard(payload, **kw):
    return real_start({k: v for k, v in payload.items() if k != "quality"}, **kw)


def nothing_refused(payload, **kw):
    """`start` as main had it: nothing to redraw was an error."""
    doc = real_start(payload, **kw)
    if doc["fill"] is None:
        raise ValueError("Nothing in this cut hides enough to redraw: the CPU fill is all it needs.")
    return doc


real_check = F.check


def pictures_of_made_only(payload, **kw):
    """`check` as main had it: no picture of a part that makes nothing (its row's CPU fill blank)."""
    out = real_check(payload, **kw)
    for rec in out["parts"].values():
        if not rec["made_px"]:
            rec.pop("cpu", None)
    return out


real_openai_request, real_target_of = F.openai_request, F.target_of


def inverted_mask(shown, mask):
    """The mask's transparency the wrong way round: GPT Image told to draw everywhere but the hole."""
    image, alpha, at = real_openai_request(shown, mask)
    a = np.array(Image.open(io.BytesIO(alpha)))
    a[..., 3] = 255 - a[..., 3]
    return image, real_png(a), at


def unchecked_target(run_on, user):
    if run_on == "openai":
        return {"transport": "openai", "runOn": "openai", "model": F.OPENAI_MODEL, "user": user or ""}
    return real_target_of(run_on, user)


real_png = F._png
MUTANTS = [
    ("openai", "OPENAI_ASK left out (its light went flat)", lambda: patched(F, "OPENAI_ASK", "")),
    ("openai", "the mask's transparency inverted", lambda: patched(F, "openai_request", inverted_mask)),
    ("openai", "the answer taken whole, not cut from where the pass's picture was put",
     lambda: patched(F, "openai_answer", lambda blob, at: real_png(
         cv2.resize(F.picture(blob), (at[0], at[1]), interpolation=cv2.INTER_AREA)))),
    ("openai", "always the square size, whatever the part's shape",
     lambda: patched(F, "OPENAI_SIZES", ((1024, 1024),))),
    ("openai", "a busy answer (429) taken as a failure", lambda: patched(F, "OPENAI_TRIES", 1)),
    ("openai", "OpenAI's whole refusal shown (it quotes the key)",
     lambda: patched(F, "openai_error", lambda e: e.read().decode() if hasattr(e, "read") else str(e))),
    ("openai", "the key not tried before the passes are sent",
     lambda: patched(F.OpenAI, "models", lambda self, *a: F.Serverless().models(*a))),
    ("openai", "a job queued on OpenAI with no key", lambda: patched(F, "target_of", unchecked_target)),
    ("openai", "a pass a restart lost failed, not sent again",
     lambda: patched(F.OpenAI, "poll", lambda self, ref: ("failed", "lost", None))),
    ("check", "every canvas printed alike (a touched part told as its redraw's)",
     lambda: patched(F, "canvas_print", lambda img, known: "0" * 16)),
    ("check", "the check's picture of a part not its canvas",
     lambda: patched(F, "_png", lambda arr: real_png(np.dstack([arr[..., :3] // 2, arr[..., 3:]])
                                                    if arr.ndim == 3 and arr.shape[2] == 4 else arr))),
    ("graph", "a FLUX-dev model named", lambda: patched(F, "MODELS", {
        **F.MODELS, ("UNETLoader", "unet_name"): "flux1-dev.safetensors"})),
    ("graph", "the noise mask left out", lambda: patched(F, "graph", unmasked)),
    ("graph", "T6's sampler settings not kept", lambda: patched(F, "STEPS", 4)),
    ("inputs", "the part's canvas shown with no white round it",
     lambda: patched(F, "model_input", lambda img, made: real_input(
         np.dstack([img[..., :3], np.full(img.shape[:2], 255, np.uint8)]), made))),
    ("inputs", "what it covers shown as the CPU filled it (main's graph: the copy the owner saw)",
     lambda: patched(F, "model_input", F.start_input)),
    ("graph", "main's denoise, 0.65", lambda: patched(F, "DENOISE", 0.65)),
    ("graph", "the head's core noised as its edge (#2041's graph)", lambda: patched(F, "graph", flat_graph)),
    ("graph", "the head's strength map flat over a hidden area",
     lambda: patched(F, "strength", lambda made, core=0.75, grow=F.GROW: F._grown(made, grow))),
    ("graph", "every part's core noised as the head's (the torso grew an arm)",
     lambda: patched(F, "core_of", lambda part: F.CORE_DENOISE)),
    ("face", "a head job made before sent without its core", lambda: patched(F, "core_of", lambda part: F.DENOISE)),
    ("graph", "the latent started from the hole the model is shown", lambda: patched(F, "graph", latent_from_hole)),
    ("graph", "the edit node shown the CPU fill (main's graph)", lambda: patched(F, "graph", shown_start)),
    ("serverless", "a worker's error cut at 300 characters, the missing file with it",
     lambda: patched(F, "worker_error", lambda raw: raw[:300])),
    ("http", "the redraw put over the frame's own pixels too",
     lambda: patched(F, "after_of", lambda img, made, res, remove=False: real_after(img, img[..., 3] > 0, res, remove))),
    ("http", "the silhouette redrawn", lambda: patched(F, "after_of", lambda img, made, res, remove=False: np.dstack([
        real_after(img, made, res, remove)[..., :3], np.full(img.shape[:2], 255, np.uint8)]))),
    ("http", "a remove pass's picture composed as a hole pass's",
     lambda: patched(F, "after_of", lambda img, made, res, remove=False: real_after(img, made, res, False))),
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
     lambda: patched(P, "redrawn", lambda img, known, after, old, before: after.copy())),
    ("take", "the redraw put on pixels made only now",
     lambda: patched(P, "redrawn", lambda img, known, after, old, before: real_redrawn(
         img, known, after, np.ones_like(old), before))),
    ("take", "the blend round the made pixels left out of the part (the seam back in the rig)",
     lambda: patched(P, "redrawn", lambda img, known, after, old, before: real_redrawn(
         img, known, after, old, after))),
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
    ("refused", "a redraw of parts that hide nothing refused with an error (main: ↻ a dead end)",
     lambda: patched(F, "start", nothing_refused)),
    ("refused", "a part that hides too little queued with the rest",
     lambda: patched(F, "_not_redrawn", lambda part, hosts, count: "a prop" if part in hosts else "")),
    ("check", "no picture of a part that makes nothing (main)", lambda: patched(F, "check", pictures_of_made_only)),
    ("target", "the shared token sent to the author's own ComfyUI",
     lambda: patched(comfy, "routed_headers", lambda base, env: dict(base))),
    ("crops", "one crop of the whole hidden area, fitted to 1 MP (below a big part's resolution)",
     lambda: patched(F, "plan_crops", one_fitted_crop)),
    ("crops", "a crop's start picture 2 px off where it is stitched back",
     lambda: patched(F, "crop_start", shifted_start)),
    ("detail", "a crop's hole shown to the model 2 px off its start picture",
     lambda: patched(F, "crop_input", shifted_input)),
    ("detail", "High detail's crops shown the CPU fill where the part is hidden",
     lambda: patched(F, "crop_input", F.crop_start)),
    ("crops", "the crops not padded round what they redraw",
     lambda: (lambda u1, u2: lambda: (u1(), u2()))(patched(F, "PAD_MIN", 1), patched(F, "PAD_SHARE", 0.0))),
    ("crops", "a crop stitched into all it was shown, context and all",
     lambda: patched(F, "crop_weight", lambda c, h, w: real_crop_weight({**c, "take": [
         max(0, c["box"][0]), max(0, c["box"][1]), min(w, c["box"][2]), min(h, c["box"][3])]}, h, w))),
    ("crops", "a fractional scale (the round trip that softens)",
     lambda: patched(F, "sized", lambda box: F.fitted(box))),
    ("match", "the made pixels' detail left unmatched", lambda: patched(F, "matched", lambda rgb, img, made, seed: rgb)),
    ("remove", "the torso told only the kinds that may cover it (main's words)",
     lambda: patched(F, "prompt_for", lambda part, quality="standard", hides=(), remove=None, covers=(): real_prompt_for(
         part, quality, hides, remove, covers if F.kind_of(part) == "head" else ()))),
    ("remove", "a leg named as its part, not as a leg",
     lambda: patched(F, "COVERS_SAID", {k: w for k, w in F.COVERS_SAID.items() if k not in ("thigh", "shin")})),
    ("kept", "a pass that draws back what covers the part taken as it comes (main)",
     lambda: patched(F, "KEPT_MAX", 2.0)),
    ("kept", "nothing measured: every pass taken", lambda: patched(F, "kept_of", lambda after, seen, made: 0.0)),
    ("kept", "made again one time fewer", lambda: patched(F, "REMOVE_TRIES", F.REMOVE_TRIES - 1)),
    ("kept", "made again from the same seed", lambda: patched(F, "RESEED", 0)),
    ("kept", "a pass that paints the background where the part goes on taken as it comes",
     lambda: patched(F, "ENDED_MAX", 2.0)),
    ("kept", "nothing left as the canvas counted", lambda: patched(F, "ended_of", lambda img, after, made: 0.0)),
    ("kept", "a part shown a hole checked against its canvas and made again too",
     lambda: patched(F, "_seen_of", lambda root, part: F._canvas_of(root, part))),
    ("leak", "the white a part is shown on taken into it (main)",
     lambda: patched(F, "leaked", lambda img, rgb, take: np.zeros(take.shape, bool))),
    ("leak", "every white the redraw paints kept off the part, inside it too",
     lambda: patched(F, "leaked", lambda img, rgb, take: take & (rgb.min(axis=2) >= F.SURROUND_MIN))),
    ("inputs", "a part's soft rim redrawn as made (main)",
     lambda: patched(F, "made_of", lambda made, part: (made["images"][part][..., 3] > 0)
                     & ~made["known"][part])),
    ("seam", "a hard seam: the redraw pasted onto its made pixels alone (main's)",
     lambda: patched(F, "blend_weight", lambda img, made, remove: made.astype(np.float32))),
    ("seam", "no rim: the occluder's outline round the hole kept and feathered in",
     lambda: patched(F, "RIM", 0)),
    ("seam", "a remove pass feathered over a hole pass's few pixels",
     lambda: patched(F, "REMOVE_REACH", F.GROW)),
    ("cast", "HOLE's cast left in the redraw", lambda: patched(F, "decast", lambda rgb, img, made: rgb)),
    ("cast", "the cast taken out of the frame's own pixels too",
     lambda: patched(F, "decast", lambda rgb, img, made: real_decast(rgb, img, np.ones_like(made)))),
    ("cast", "the cast moved by darkening (green kept, red and blue cut)",
     lambda: patched(F, "decast", darkened_decast)),
    ("detail", "High detail run as Standard", lambda: patched(F, "start", as_standard)),
    ("detail", "the silhouette taken from the stitch", lambda: patched(F, "detail_after", lambda img, made, c, p, s, remove=False: np.dstack([
        real_detail_after(img, made, c, p, s, remove)[..., :3], np.full(img.shape[:2], 255, np.uint8)]))),
    ("detail", "every pass stitched from the first pass's picture",
     lambda: patched(F, "output_key", lambda root, part, k: f"{root}/{part}.out0.png")),
    ("detail", "every pass shown the first crop",
     lambda: patched(F, "input_key", lambda root, part, k: f"{root}/{part}.in.png")),
    ("route", "🎨 back on the project's setting: My computer unless the request says",
     lambda: patched(F, "DEFAULT_RUN_ON", "local")),
    ("pod", "the shared Cloudflare token sent to an R&D pod",
     lambda: patched(F, "POD_HEADERS", {**F.POD_HEADERS, "CF-Access-Client-Id": SHARED["CF_ACCESS_CLIENT_ID"]})),
    ("pod", "a running pod with no GPU taken for one", lambda: patched(F, "gpu_comfy", lambda url: True)),
    ("pod", "a pod that stopped asked for anyway", lambda: patched(F, "pod_base", lambda pod: FAKE.base)),
    ("face", "the head told only 'head … skin, eyes, hair' (main's instruction)",
     lambda: patched(F, "prompt_for", main_prompt_for)),
    ("face", "the face's features not kept with the job",
     lambda: patched(P, "build", lambda v, **kw: ({**cached_build(v, **kw)[0], "hides": {}},
                                                  cached_build(v, **kw)[1]))),
    ("face", "a head job made before: its eyewear not ruled out",
     lambda: patched(F, "NO_EYEWEAR", "")),
    ("face", "the head shown a hole the hand's shape (#2045's graph: it drew a finger back)",
     lambda: patched(F, "REMOVES", ("torso",))),
    ("face", "what covers the head not kept with the job",
     lambda: patched(P, "build", lambda v, **kw: ({**cached_build(v, **kw)[0], "covers": {}},
                                                  cached_build(v, **kw)[1]))),
    ("face", "the head told to remove what covers it, not named",
     lambda: patched(F, "said_covers", lambda covers: "")),
    ("remove", "the torso shown a hole the arm's shape (#2041's graph: it drew the arm back)",
     lambda: patched(F, "REMOVES", ())),
    ("remove", "the torso noised 0.9 of the way (the arm it was shown stayed)",
     lambda: patched(F, "REMOVE_DENOISE", 0.9)),
    ("remove", "the torso shown its CPU fill, not what covers it",
     lambda: patched(F, "pass_input", lambda img, made, crop, seen=None: real_pass_input(
         img, made, crop, img if seen is not None else None))),
    ("armed", "the torso's picture never checked (main: `kept_of` alone)", lambda: patched(F, "ARM_CHECKED", ())),
    ("armed", "a pass SAM finds an arm in taken", lambda: patched(F, "ARM_MAX", 2.0)),
    ("armed", "what SAM finds over the CPU fill counted too",
     lambda: patched(F, "armed_of", lambda img, after, made, found: float((made & found).sum())
                     / max(1, int(made.sum())))),
    ("armed", "the picture's alpha read the wrong way round", lambda: patched(F, "found_of", found_flipped)),
    ("armed", "SAM asked for the sleeve only", lambda: patched(F, "ARM_WORDS", ("sleeve",))),
    ("armed", "SAM's own score threshold", lambda: patched(F, "SAM_THRESHOLD", 0.5)),
    ("armed", "High detail's crops not checked",
     lambda: patched(F, "found_at", lambda img, crops, founds: None if crops else real_found_at(img, crops, founds))),
    ("remove", "a torso job made before told to remove what it is not shown",
     lambda: patched(F, "prompt_for", lambda part, quality="standard", hides=(), remove=None, covers=():
                     real_prompt_for(part, quality, hides, None, covers))),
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
