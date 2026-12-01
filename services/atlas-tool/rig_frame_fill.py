"""Frame to rig F3: the GPU redraw of what each part hides (docs/design/frame-to-rig.md §4.4, §12 F3).

🦴 Create rig fills what a part hides on the CPU (`rig_frame_parts.cpu_fill`): its outline kept, its
inside a smear past the seams. This redraws that area with Qwen-Image-Edit-2509 (Apache-2.0, the T6
blueprints' model) through ComfyUI, one masked pass per part, and keeps each result beside the cut,
for the author to take or leave per part (`rig_frame_parts.run`'s `gpu`):

1. **The canvases are the parts job's own** (`rig_frame_parts.build` on the same request): each part
   made whole on its canvas, turned to its bone's rest. Its made pixels — what it covers that the
   frame does not show — are what the redraw paints; the frame's own pixels and the silhouette stay.
2. **One pass per part, the part alone** (§4.4: with the frame around a hole the model draws the
   occluder back into it): the part on white with what it covers grey, scaled to LONG_SIDE, that
   area grown GROW px as the latent noise mask, and an instruction per kind of part.
3. **Queued and resumed, never waited on in a request.** `start` answers at once. A thread runs the
   job's passes, one pass at a time in the whole process (the GPU is spent serially), each recorded
   in `fill.json` (compare-and-swap) as it is submitted, under a lease on the job. A container that
   replaces this one re-attaches to a pass in flight rather than paying for it twice
   (`resume_orphans` at boot, `view` when a read finds the job orphaned). A pass that fails, is lost
   twice or outlives PART_TIMEOUT_SECONDS is `failed`: that part keeps its CPU fill.

Where it runs is the project's ⚙ Run generation on (`target_of`): RunPod serverless (the job body
carries the graph and its images) or a ComfyUI over HTTP — the author's own through the tunnel, or an
R&D pod — whose installed model files are looked up first (a pod's ComfyUI-Manager installs the edit
model in a subfolder) and whose missing node or model fails the job before anything is spent.

    <client>/<project>/rig-from-frame/<job>/fill/<fill>/
        fill.json         where it runs, each part's pass and its state, the cut's ETag it was made on
        <part>.cpu.png    the part's canvas as the CPU filled it (the "before")
        <part>.mask.png   its made pixels on that canvas (white): what is redrawn
        <part>.in.png     what the model is shown: the part alone, what it covers grey, scaled
        <part>.gpu.png    the canvas with the redraw in its made pixels (the "after"), once done
    <client>/<project>/_jobs/rigfill/<fill>.json   `{job}` while the job runs: what the boot sweep reads

Authoring scratch, like the cut: never baked. A redraw ships only through the parts job's sheet.
"""
from __future__ import annotations

import base64
import io
import json
import os
import threading
import time
import urllib.parse
import uuid
from collections.abc import Callable
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import cv2
import numpy as np
from PIL import Image

import cloud_paths as project_paths
import rig_frame_parts as P
import rig_from_frame as R
import storage
from iw_common import comfy, lease

# The model, as the T6 variant blueprint names its files (`blueprints_src/qwen_bust_face_variant`):
# one transfer to the volume serves both. A gate holds the two to the same files.
MODELS = {
    ("UNETLoader", "unet_name"): "qwen_image_edit_2509_fp8_e4m3fn.safetensors",
    ("CLIPLoader", "clip_name"): "qwen_2.5_vl_7b_fp8_scaled.safetensors",
    ("VAELoader", "vae_name"): "qwen_image_vae.safetensors",
}
EDIT_NODE = "TextEncodeQwenImageEditPlus"
# T6's sampler settings: ComfyUI's own Image Edit (Qwen 2509) template without its 4-step LoRA.
STEPS, CFG, SHIFT = 20, 2.5, 3.0

# A part making fewer pixels than this keeps the CPU fill: a seam that thin is what Telea paints well.
MIN_MADE = 200
LONG_SIDE = 1024
GROW = 4
HOLE = 128
MAX_PARTS = 24
PART_TIMEOUT_SECONDS = float(os.environ.get("RIG_FILL_PART_TIMEOUT") or 1800)
POLL_FIRST, POLL_MAX = 3.0, 15.0
# A target that does not know a pass just submitted may not have filed it yet.
LOST_GRACE_SECONDS = 60.0
RESUME_WINDOW_HOURS = 12.0
ATTEMPTS = 2

KEEP = (" Keep everything outside the grey area exactly as it is: the same character, style, colours, "
        "lighting and line work. Do not draw anything in the white background.")
PROMPTS = {
    "torso": "Fill the grey area with the rest of the body and its clothing as they continue behind "
             "where the arms and hands were: the same fabric, folds, print, colours and shading. Do "
             "not draw arms, hands or fingers.",
    "neck": "Fill the grey area with the rest of the neck as it continues behind what covered it: "
            "the same skin, collar or jewellery and shading. Do not draw a chin, a hand or fingers.",
    "head": "Fill the grey area with the rest of the head: the same skin, hair and shading. Do not "
            "draw a hand or fingers.",
    "upper_arm": "Fill the grey area with the rest of the upper arm as it continues behind the "
                 "forearm and hand in front of it: the same skin or sleeve, muscles, tattoos and "
                 "shading, ending in a rounded elbow. Do not draw a forearm, a hand or fingers.",
    "lower_arm": "Fill the grey area with the rest of the forearm as it continues behind the hand, up "
                 "to the wrist: the same skin or sleeve, jewellery and shading. Do not draw a hand or "
                 "fingers.",
    "hand": "Fill the grey area with the rest of the hand and its fingers as they continue behind "
            "what covers them: the same skin, rings and shading.",
}
OTHER = ("Fill the grey area with the rest of this part of the character as it continues behind "
         "what covered it: the same material, colours and shading. Do not draw anything that was in "
         "front of it.")

FILL_ID = P.FILL_ID
LEASE_TOOL = "rigFill"
INSTANCE_ID = ((os.environ.get("RAILWAY_REPLICA_ID") or os.environ.get("RAILWAY_DEPLOYMENT_ID")
                or uuid.uuid4().hex)[:24])
SETTLED = ("done", "failed")

# One pass at a time in this process: the GPU is spent serially, and a warm worker reused.
_GPU = threading.Semaphore(1)
_LIVE: set[str] = set()
_LIVE_LOCK = threading.Lock()

# Seams the fixtures replace.
_sleep = time.sleep
_now = time.time
# The author's own ComfyUI (per-user routing): `{COMFY_URL, CF_ACCESS_*}` or {} for the shared one.
# `ui_server` points this at `resolve_user_comfy_env`.
user_comfy_env: Callable[[str], dict] = lambda user: {}


class Lost(RuntimeError):
    """The target has no record of the pass: it is submitted again, once."""


# --- what the model is shown ---------------------------------------------------------------------


def kind_of(part: str) -> str:
    return part[:-2] if part[-2:] in ("_l", "_r") else part


def prompt_for(part: str) -> str:
    return PROMPTS.get(kind_of(part), OTHER) + KEEP


def scaled_size(w: int, h: int) -> tuple[int, int]:
    """The canvas scaled so its long side is LONG_SIDE, each side a multiple of 16 (the latent's)."""
    k = LONG_SIDE / max(w, h)
    return max(16, int(round(w * k / 16)) * 16), max(16, int(round(h * k / 16)) * 16)


def model_input(img: np.ndarray, made: np.ndarray) -> np.ndarray:
    """The part alone on white, what it covers grey, at `scaled_size` (RGB)."""
    a = img[..., 3:4].astype(np.float32) / 255.0
    rgb = img[..., :3].astype(np.float32) * a + 255.0 * (1 - a)
    rgb[made] = HOLE
    size = scaled_size(img.shape[1], img.shape[0])
    return np.clip(np.rint(cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC)), 0, 255).astype(np.uint8)


def model_mask(made: np.ndarray) -> np.ndarray:
    """The made pixels grown GROW px (the redraw blends into the part's own), at `scaled_size`."""
    grow = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * GROW + 1,) * 2)
    m = cv2.dilate(made.astype(np.uint8), grow) * 255
    size = scaled_size(made.shape[1], made.shape[0])
    return cv2.resize(m, size, interpolation=cv2.INTER_NEAREST)


def graph(image: str, mask: str, prompt: str, seed: int, models: dict, prefix: str) -> dict:
    """One masked pass as a ComfyUI API prompt, ComfyUI core nodes only: the part image, its mask
    as the latent noise mask, Qwen-Image-Edit-2509 told what goes on there, the decode saved."""
    return {
        "load": {"class_type": "LoadImage", "inputs": {"image": image}},
        "mask_img": {"class_type": "LoadImage", "inputs": {"image": mask}},
        "mask": {"class_type": "ImageToMask", "inputs": {"image": ["mask_img", 0], "channel": "red"}},
        "unet": {"class_type": "UNETLoader",
                 "inputs": {"unet_name": models["unet_name"], "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader",
                 "inputs": {"clip_name": models["clip_name"], "type": "qwen_image", "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": models["vae_name"]}},
        "pos": {"class_type": EDIT_NODE, "inputs": {"clip": ["clip", 0], "vae": ["vae", 0],
                                                    "image1": ["load", 0], "prompt": prompt}},
        "neg": {"class_type": EDIT_NODE, "inputs": {"clip": ["clip", 0], "vae": ["vae", 0],
                                                    "image1": ["load", 0], "prompt": ""}},
        "enc": {"class_type": "VAEEncode", "inputs": {"pixels": ["load", 0], "vae": ["vae", 0]}},
        "noise_mask": {"class_type": "SetLatentNoiseMask",
                       "inputs": {"samples": ["enc", 0], "mask": ["mask", 0]}},
        "shift": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["unet", 0], "shift": SHIFT}},
        "norm": {"class_type": "CFGNorm", "inputs": {"model": ["shift", 0], "strength": 1.0}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["norm", 0], "positive": ["pos", 0], "negative": ["neg", 0],
            "latent_image": ["noise_mask", 0], "seed": int(seed), "steps": STEPS, "cfg": CFG,
            "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
        "decode": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["decode", 0], "filename_prefix": prefix}},
    }


def after_of(img: np.ndarray, made: np.ndarray, result: bytes) -> np.ndarray:
    """The canvas with the model's picture in its made pixels: the frame's own pixels and the
    silhouette (alpha) stay the canvas's."""
    out = np.array(Image.open(io.BytesIO(result)).convert("RGB"))
    full = cv2.resize(out, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA)
    after = img.copy()
    after[made, :3] = full[made]
    return after


# --- where it runs ---------------------------------------------------------------------------------


def target_of(run_on: str, user: str) -> dict:
    """What `fill.json` records of where the passes run: the transport ⚙ Run generation on picks
    and whose ComfyUI an HTTP one is. No address and no secret: those are read again when the job
    runs (`transport_for`)."""
    transport = "serverless" if run_on == "pod" else "http"
    return {"transport": transport, "runOn": "pod" if transport == "serverless" else "local",
            "user": user or ""}


def installed_as(want: str, have: list) -> list[str]:
    """How a ComfyUI names the model file `want` among its files `have`: a file installed in a
    subfolder (ComfyUI-Manager puts the edit model in `qwen-image-edit/`) is named with it."""
    return [h for h in have if isinstance(h, str) and h.replace("\\", "/").rsplit("/", 1)[-1] == want]


def transport_for(target: dict):
    if target.get("transport") == "serverless":
        return Serverless()
    env = user_comfy_env(str(target.get("user") or "")) or {}
    base = (str(env.get("COMFY_URL") or "").strip().rstrip("/") or comfy.comfy_url())
    if not base:
        raise RuntimeError("Run generation on is 'My computer', and no ComfyUI address is set "
                           "(COMFY_URL).")
    return Http(base, comfy.routed_headers(comfy.cf_headers(), env))


class Http:
    """A ComfyUI over HTTP: the author's own through the tunnel, or an R&D pod."""

    kind = "http"
    TIMEOUT = 30.0

    def __init__(self, base: str, headers: dict) -> None:
        self.base = base.rstrip("/")
        self.headers = dict(headers)

    def _get(self, path: str) -> dict:
        return comfy.get_json(f"{self.base}{path}", self.headers, self.TIMEOUT)

    def _post(self, path: str, body: object) -> dict:
        return comfy.post_json(f"{self.base}{path}", body, self.headers, self.TIMEOUT)

    def models(self) -> dict:
        """The model files as this ComfyUI names them (a file installed in a subfolder is named with
        it), after checking the edit node is installed. RuntimeError naming what is missing."""
        try:
            if not self._get(f"/object_info/{EDIT_NODE}").get(EDIT_NODE):
                raise RuntimeError(f"ComfyUI at {self.base} has no {EDIT_NODE} node: update ComfyUI.")
            out = {}
            for (node, field), want in MODELS.items():
                info = self._get(f"/object_info/{node}")
                hit = installed_as(want, info[node]["input"]["required"][field][0])
                if not hit:
                    raise RuntimeError(f"ComfyUI at {self.base} does not have {want} ({node}).")
                out[field] = hit[0]
            return out
        except (KeyError, IndexError, TypeError) as e:
            raise RuntimeError(f"ComfyUI at {self.base} answered its node list oddly ({e}).") from e

    def _upload(self, name: str, data: bytes) -> str:
        b = uuid.uuid4().hex
        body = (f'--{b}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
                "Content-Type: image/png\r\n\r\n").encode() + data + (
            f'\r\n--{b}\r\nContent-Disposition: form-data; name="type"\r\n\r\ninput'
            f'\r\n--{b}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n--{b}--\r\n'
        ).encode()
        req = Request(f"{self.base}/upload/image", data=body, method="POST",
                      headers={"Content-Type": f"multipart/form-data; boundary={b}", **self.headers})
        got = json.loads(urlopen(req, timeout=120).read())
        sub = got.get("subfolder")
        return f"{sub}/{got.get('name', name)}" if sub else str(got.get("name", name))

    def submit(self, g: dict, images: dict) -> dict:
        names = {n: self._upload(n, data) for n, data in images.items()}
        for node in g.values():
            if node["class_type"] == "LoadImage":
                node["inputs"]["image"] = names[node["inputs"]["image"]]
        pid = self._post("/prompt", {"prompt": g, "client_id": "iw-rig-fill"}).get("prompt_id")
        if not pid:
            raise RuntimeError("ComfyUI took the prompt but named no prompt_id.")
        return {"promptId": str(pid)}

    def _queued(self, pid: str) -> bool:
        q = self._get("/queue")
        return any(isinstance(e, list) and len(e) > 1 and e[1] == pid
                   for e in (q.get("queue_running") or []) + (q.get("queue_pending") or []))

    def poll(self, ref: dict) -> tuple[str, object, dict | None]:
        pid = ref["promptId"]
        entry = comfy.history_entry(self.base, pid, self.headers, self.TIMEOUT)
        if entry is None:
            if self._queued(pid):
                return "running", None, None
            raise Lost(f"ComfyUI has no prompt {pid}")
        status = entry.get("status") or {}
        bad = comfy.describe_execution_error(status)
        if bad or status.get("status_str") == "error":
            return "failed", bad or "ComfyUI reported an error", None
        if not status.get("completed", True):
            return "running", None, None
        try:
            im = entry["outputs"]["save"]["images"][0]
        except (KeyError, IndexError, TypeError):
            return "failed", "ComfyUI finished with no saved picture", None
        q = urllib.parse.urlencode({"filename": im["filename"], "subfolder": im.get("subfolder", ""),
                                    "type": im.get("type", "output")})
        with urlopen(Request(f"{self.base}/view?{q}", headers=self.headers), timeout=120) as r:
            return "done", r.read(), None

    def cancel(self, ref: dict) -> None:
        pid = ref.get("promptId")
        try:
            running = any(isinstance(e, list) and len(e) > 1 and e[1] == pid
                          for e in self._get("/queue").get("queue_running") or [])
            self._post("/queue", {"delete": [pid]})
            if running:
                self._post("/interrupt", {})
        except (HTTPError, URLError, OSError, ValueError) as e:
            print(f"[rig-fill] could not cancel prompt {pid} ({e})", flush=True)


class Serverless:
    """The RunPod serverless endpoint: the job body carries the graph and its images; the worker
    answers the saved picture base64 (services/atlas-serverless)."""

    kind = "serverless"

    def models(self) -> dict:
        # A serverless worker cannot be asked for its files; a missing one fails the job there.
        return {field: name for (_node, field), name in MODELS.items()}

    def submit(self, g: dict, images: dict) -> dict:
        import batch_atlas

        job = {"input": {"workflow": g, "images": [
            {"name": n, "image": base64.b64encode(data).decode("ascii")} for n, data in images.items()]}}
        jid, endpoint = batch_atlas.runpod_submit(job)
        return {"jobId": jid, "endpoint": endpoint}

    def poll(self, ref: dict) -> tuple[str, object, dict | None]:
        import batch_atlas

        try:
            st = batch_atlas.runpod_status(ref["jobId"], ref.get("endpoint") or "")
        except batch_atlas.RunPodHTTPError as e:
            if getattr(e, "code", None) == 404:
                raise Lost(f"RunPod has no job {ref['jobId']}") from e
            raise
        status = str(st.get("status") or "").upper()
        usage = batch_atlas.runpod_usage(st)
        if status in ("FAILED", "CANCELLED", "TIMED_OUT"):
            return "failed", f"RunPod job {status}: {str(st.get('error') or '')[:300]}", usage
        if status != "COMPLETED":
            return "running", None, None
        out = st.get("output") or {}
        if isinstance(out, dict) and out.get("error"):
            return "failed", str(out.get("error"))[:300], usage
        images = (out or {}).get("images") or []
        mine = [im for im in images if str(im.get("filename", "")).startswith(ref.get("prefix", ""))]
        chosen = (mine or images or [None])[0]
        if not chosen or not chosen.get("image"):
            return "failed", "the RunPod job answered no picture", usage
        return "done", base64.b64decode(chosen["image"]), usage

    def cancel(self, ref: dict) -> None:
        import batch_atlas

        batch_atlas.runpod_cancel(ref["jobId"], ref.get("endpoint") or "")


# --- records ---------------------------------------------------------------------------------------


def _prefix() -> str:
    """`<client>/<project>` of the calling thread, without hydrating its staging."""
    return project_paths.r2_project_prefix(project_paths.r2_slug(project_paths.client_name()),
                                           project_paths.r2_slug(project_paths.project_name()))


def fill_root(prefix: str, job: str, fid: str) -> str:
    return f"{prefix}/rig-from-frame/{job}/fill/{fid}"


def _pointer(prefix: str, fid: str) -> str:
    return f"{prefix}/_jobs/rigfill/{fid}.json"


def _png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG")
    return buf.getvalue()


def _read(key: str) -> tuple[dict | None, str | None]:
    got = storage.get_with_etag(key)
    if not got:
        return None, None
    body, etag = got
    try:
        doc = json.loads(body)
    except ValueError:
        return None, etag
    return (doc if isinstance(doc, dict) else None), etag


def _cas(key: str, mutate: Callable[[dict], dict | None], attempts: int = 5) -> dict | None:
    """Read-modify-write on the ETag just read; what landed, or None."""
    for _ in range(attempts):
        doc, etag = _read(key)
        if doc is None:
            return None
        new = mutate(json.loads(json.dumps(doc)))
        if new is None:
            return None
        try:
            storage.put(key, json.dumps(new, indent=1).encode(), "application/json",
                        if_match=etag or "*")
            return new
        except storage.Conflict:
            continue
    print(f"[rig-fill] {key}: gave up after {attempts} conflicting writes", flush=True)
    return None


def _set_part(key: str, part: str, **changes) -> dict | None:
    def mutate(doc: dict) -> dict:
        doc["parts"][part].update(changes)
        return doc

    return _cas(key, mutate)


# --- starting a job --------------------------------------------------------------------------------


def start(payload: dict, *, prefix: str, user: str, run_on: str, run: bool = True) -> dict:
    """Queue the GPU redraw of a cut's parts. `payload` is the parts job's request without a sheet
    (the launcher's placement), plus `parts` (the parts to redraw, default every part that makes at
    least MIN_MADE pixels), `seed` and `cutEtag` (the cut's `cut.json` ETag the page shows). The
    canvases are made and stored at once (seconds of CPU); the passes run on a thread. ValueError for
    anything the author can fix."""
    v = P.validate({k: x for k, x in payload.items() if k not in ("parts_to_redraw", "seed", "cutEtag")},
                   sheet=False)
    only = payload.get("parts_to_redraw")
    if only is not None and not (isinstance(only, list) and all(isinstance(n, str) for n in only)):
        raise ValueError("parts_to_redraw names the parts to redraw.")
    seed = payload.get("seed")
    if seed is None:
        seed = int.from_bytes(os.urandom(4), "big")
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2 ** 53:
        raise ValueError("seed is a whole number.")
    cut_etag = payload.get("cutEtag")
    if cut_etag is not None and not isinstance(cut_etag, str):
        raise ValueError("cutEtag is the cut's ETag or null.")
    made, cut = P.build(v, project_prefix=prefix, get=storage.get)
    hosts = {p["name"] for p in cut.get("props") or [] if p.get("take", True)}
    unknown = sorted(set(only or []) - set(made["images"]))
    if unknown:
        raise ValueError("No part " + ", ".join(unknown) + " is made from this cut.")
    parts, skipped = {}, {}
    for n in [x for x in v["order"] if x in made["images"]]:
        img, known = made["images"][n], made["known"][n]
        mask = (img[..., 3] > 0) & ~known
        count = int(mask.sum())
        if only is not None and n not in only:
            continue
        if n in hosts:
            skipped[n] = "a prop: nothing behind it is made"
        elif count < MIN_MADE:
            skipped[n] = f"hides {count} px: the CPU fill paints a seam that thin"
        else:
            parts[n] = (img, mask, count)
    if not parts:
        raise ValueError("Nothing in this cut hides enough to redraw: the CPU fill is all it needs.")
    if len(parts) > MAX_PARTS:
        raise ValueError(f"At most {MAX_PARTS} parts are redrawn at once.")
    fid = f"fill-{uuid.uuid4().hex[:12]}"
    root = fill_root(prefix, v["job"], fid)
    recs = {}
    for i, (n, (img, mask, count)) in enumerate(parts.items()):
        storage.put(f"{root}/{n}.cpu.png", _png(img), "image/png")
        storage.put(f"{root}/{n}.mask.png", _png(mask.astype(np.uint8) * 255), "image/png")
        storage.put(f"{root}/{n}.in.png", _png(model_input(img, mask)), "image/png")
        w, h = img.shape[1], img.shape[0]
        recs[n] = {"status": "queued", "seed": (seed + i) % 2 ** 53, "made_px": count,
                   "size": [w, h], "scaled": list(scaled_size(w, h)), "attempts": 0}
    doc = {
        "version": 1, "fill": fid, "job": v["job"], "cutEtag": cut_etag, "by": user or "",
        "made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(_now())), "madeAt": _now(),
        "status": "queued", "target": target_of(run_on, user), "parts": recs, "skipped": skipped,
    }
    storage.put(f"{root}/fill.json", json.dumps(doc, indent=1).encode(), "application/json",
                if_none_match="*")
    storage.put(_pointer(prefix, fid), json.dumps({"job": v["job"]}).encode(), "application/json")
    if run:
        adopt(prefix, v["job"], fid)
    return doc


# --- running it ------------------------------------------------------------------------------------


class Hold:
    """This container's lease on one job, renewed until `release()`, or until a renewal is refused
    (`lost`: another container took it)."""

    def __init__(self, prefix: str, fid: str) -> None:
        c, p = prefix.strip("/").split("/")[-2:]
        self.key = lease.LeaseKey(LEASE_TOOL, c, p, fid)
        self.fid = fid
        self.lost = False
        self._stop = threading.Event()
        self.acquired = lease.acquire(self.key, _holder())
        if self.acquired:
            threading.Thread(target=self._beat, daemon=True, name=f"rig-fill-lease-{fid}").start()

    def _beat(self) -> None:
        while not self._stop.wait(lease.LEASE_HEARTBEAT_MS / 1000.0):
            try:
                if not lease.heartbeat(self.key, _holder()):
                    self.lost = True
                    return
            except Exception:  # noqa: BLE001 — the lease's expiry is the backstop
                pass

    def release(self) -> None:
        self._stop.set()
        try:
            lease.release(self.key, _holder())
        except Exception:  # noqa: BLE001 — it expires on its own
            pass


def _holder() -> lease.LeaseHolder:
    return lease.LeaseHolder("atlas-tool", INSTANCE_ID)


def adopt(prefix: str, job: str, fid: str, *, wait: bool = False) -> str:
    """Run (or go on running) job `fid` in THIS container: `"adopted"`, `"busy"` (it already runs
    here) or `"held"` (another container runs it)."""
    with _LIVE_LOCK:
        if fid in _LIVE:
            return "busy"
        _LIVE.add(fid)
    hold = Hold(prefix, fid)
    if not hold.acquired:
        with _LIVE_LOCK:
            _LIVE.discard(fid)
        return "held"
    if wait:
        _work(prefix, job, fid, hold)
    else:
        threading.Thread(target=_work, args=(prefix, job, fid, hold), daemon=True,
                         name=f"rig-fill-{fid}").start()
    return "adopted"


def _work(prefix: str, job: str, fid: str, hold: Hold) -> None:
    root = fill_root(prefix, job, fid)
    key = f"{root}/fill.json"
    try:
        with _GPU:
            doc, _ = _read(key)
            if not doc or doc.get("status") == "done":
                return
            _cas(key, lambda d: {**d, "status": "running"})
            try:
                transport = transport_for(doc.get("target") or {})
                models = transport.models()
            except Exception as e:  # noqa: BLE001 — every part keeps its CPU fill, and says why
                why = str(e)[:400]
                for n, rec in doc["parts"].items():
                    if rec["status"] not in SETTLED:
                        _set_part(key, n, status="failed", error=why)
                return
            for n in list(doc["parts"]):
                if hold.lost:
                    return
                _pass(key, root, n, transport, models, hold)
    except Exception as e:  # noqa: BLE001 — a job that cannot go on is closed, not left running
        print(f"[rig-fill] {fid} stopped ({e})", flush=True)
    finally:
        if not hold.lost:
            _close(key, prefix, fid)
        hold.release()
        with _LIVE_LOCK:
            _LIVE.discard(fid)


def _close(key: str, prefix: str, fid: str) -> None:
    doc, _ = _read(key)
    if not doc or any(r["status"] not in SETTLED for r in doc["parts"].values()):
        return
    _cas(key, lambda d: {**d, "status": "done", "finishedAt": _now()})
    try:
        storage.delete(_pointer(prefix, fid))
    except Exception as e:  # noqa: BLE001 — a stale pointer only costs a boot sweep a read
        print(f"[rig-fill] could not drop the pointer of {fid} ({e})", flush=True)


def _pass(key: str, root: str, part: str, transport, models: dict, hold: Hold) -> None:
    """One part's pass to an end: submitted (or re-attached to), awaited, collected."""
    while True:
        doc, _ = _read(key)
        rec = (doc or {}).get("parts", {}).get(part)
        if not rec or rec["status"] in SETTLED:
            return
        if needs_submit(rec):
            if rec["attempts"] >= ATTEMPTS:
                _set_part(key, part, status="failed", error="lost by the GPU service twice")
                return
            prefix = f"ftr_{doc['fill']}_{part}"
            images = {f"{prefix}.png": storage.get(f"{root}/{part}.in.png"),
                      f"{prefix}_mask.png": _png(model_mask(_mask_of(root, part)))}
            g = graph(f"{prefix}.png", f"{prefix}_mask.png", prompt_for(part), rec["seed"], models, prefix)
            try:
                ref = transport.submit(g, images)
            except Exception as e:  # noqa: BLE001 — the part keeps its CPU fill
                _set_part(key, part, status="failed", error=f"not submitted: {str(e)[:300]}")
                return
            rec = (_set_part(key, part, status="submitted", ref={**ref, "prefix": prefix},
                             submittedAt=_now(), attempts=rec["attempts"] + 1) or {}).get("parts", {}).get(part)
            if not rec:
                return
        state, got, usage = _await(transport, rec, hold)
        if state == "lost":
            _set_part(key, part, status="queued", ref=None, error=str(got)[:300])
            continue
        if state == "stop":
            return
        extra = {"usage": usage} if usage else {}
        if state == "done":
            try:
                img = np.array(Image.open(io.BytesIO(storage.get(f"{root}/{part}.cpu.png"))).convert("RGBA"))
                storage.put(f"{root}/{part}.gpu.png", _png(after_of(img, _mask_of(root, part), got)),
                            "image/png")
            except Exception as e:  # noqa: BLE001 — an unreadable picture fails this part only
                _set_part(key, part, status="failed", error=f"the picture could not be read: {e}", **extra)
                return
            _set_part(key, part, status="done", seconds=round(_now() - rec["submittedAt"], 1), **extra)
        else:
            _set_part(key, part, status="failed", error=str(got)[:400], **extra)
        return


def timed_out(since: float) -> bool:
    """A pass submitted at `since` has run past PART_TIMEOUT_SECONDS: cold starts included."""
    return _now() - since > PART_TIMEOUT_SECONDS


def needs_submit(rec: dict) -> bool:
    """A pass recorded as submitted is in flight somewhere: it is awaited, never submitted again."""
    return rec["status"] != "submitted"


def _mask_of(root: str, part: str) -> np.ndarray:
    m = np.array(Image.open(io.BytesIO(storage.get(f"{root}/{part}.mask.png"))))
    return (m[..., 0] if m.ndim == 3 else m) > 127


def _await(transport, rec: dict, hold: Hold) -> tuple[str, object, dict | None]:
    """Poll one pass to an answer: `("done", picture, usage)`, `("failed", why, usage)`, `("lost",
    why, None)` (the target has no record of it past LOST_GRACE_SECONDS) or `("stop", …)` (another
    container took the job). Past PART_TIMEOUT_SECONDS from its submission it is cancelled and failed."""
    ref, since = rec["ref"], float(rec.get("submittedAt") or _now())
    wait = POLL_FIRST
    while True:
        if hold.lost:
            return "stop", None, None
        try:
            state, got, usage = transport.poll(ref)
        except Lost as e:
            if _now() - since > LOST_GRACE_SECONDS:
                return "lost", str(e), None
            state, got, usage = "running", None, None
        except Exception as e:  # noqa: BLE001 — an unreadable status is read again
            print(f"[rig-fill] status read failed ({e}); trying again", flush=True)
            state, got, usage = "running", None, None
        if state != "running":
            return state, got, usage
        if timed_out(since):
            try:
                transport.cancel(ref)
            except Exception as e:  # noqa: BLE001 — the timeout stands whatever the cancel did
                print(f"[rig-fill] cancel failed ({e})", flush=True)
            return "failed", f"timed out after {int(PART_TIMEOUT_SECONDS // 60)} min: the CPU fill stays", None
        _sleep(wait)
        wait = min(POLL_MAX, wait * 1.5)


# --- reading and resuming --------------------------------------------------------------------------


def _held_elsewhere(prefix: str, fid: str) -> bool:
    c, p = prefix.strip("/").split("/")[-2:]
    try:
        row = lease.held_by(lease.LeaseKey(LEASE_TOOL, c, p, fid))
    except Exception:  # noqa: BLE001 — unreadable holds nobody
        return False
    return row is not None and not lease.is_same_holder(row, _holder())


def _resume(prefix: str, job: str, fid: str, doc: dict) -> str:
    """Take on a job nobody runs (its container gone): `"adopted"`, or why not."""
    if doc.get("status") == "done":
        return "done"
    if _now() - float(doc.get("madeAt") or 0) > RESUME_WINDOW_HOURS * 3600:
        return "old"
    with _LIVE_LOCK:
        if fid in _LIVE:
            return "busy"
    if _held_elsewhere(prefix, fid):
        return "held"
    return adopt(prefix, job, fid)


def view(prefix: str, job: str, fid: str) -> dict | None:
    """One job as a status read answers it. A job left unfinished with nobody holding it is taken
    on here, so reading it is enough to resume it."""
    doc, _ = _read(f"{fill_root(prefix, job, fid)}/fill.json")
    if not doc:
        return None
    _resume(prefix, job, fid, doc)
    return doc


def listing(prefix: str, job: str, limit: int = 8) -> list[dict]:
    """The cut's redraws, newest first."""
    out = []
    for pref in storage.list_prefixes(f"{prefix}/rig-from-frame/{job}/fill/", complete=False):
        fid = pref.rstrip("/").rsplit("/", 1)[-1]
        if FILL_ID.match(fid):
            got = view(prefix, job, fid)
            if got:
                out.append(got)
    out.sort(key=lambda d: float(d.get("madeAt") or 0), reverse=True)
    return out[:limit]


def resume_orphans() -> list[str]:
    """At boot: take on every job the last container left unfinished. Never raises."""
    adopted = []
    try:
        projects = [tuple(pp.strip("/").split("/")) for cp in storage.list_prefixes("", complete=False)
                    for pp in storage.list_prefixes(cp, complete=False)]
    except Exception as e:  # noqa: BLE001 — a bucket it cannot list costs the resume, not the tool
        print(f"[rig-fill] could not list projects ({e})", flush=True)
        return adopted
    for parts in projects:
        if len(parts) != 2 or any(project_paths.r2_slug(x) != x for x in parts):
            continue
        prefix = project_paths.r2_project_prefix(*parts)
        try:
            for item in storage.list_keys(f"{prefix}/_jobs/rigfill/", complete=False):
                fid = item["key"].rsplit("/", 1)[-1].removesuffix(".json")
                if not FILL_ID.match(fid):
                    continue
                ptr = json.loads(storage.get(item["key"]) or b"{}")
                job = str(ptr.get("job") or "")
                if not R.JOB.match(job):
                    continue
                doc, _ = _read(f"{fill_root(prefix, job, fid)}/fill.json")
                if doc and _resume(prefix, job, fid, doc) == "adopted":
                    adopted.append(fid)
        except Exception as e:  # noqa: BLE001 — one project must not stop the rest
            print(f"[rig-fill] could not scan {prefix} ({e})", flush=True)
    if adopted:
        print(f"[rig-fill] resuming {len(adopted)} redraw(s) the last container left: "
              f"{', '.join(adopted)}", flush=True)
    return adopted
