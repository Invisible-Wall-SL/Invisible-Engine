"""Frame to rig — OpenAI's GPT Image as 🎨's redraw engine, A/B'd against the Qwen passes.

Not a gate and not app code: it measures the owner's frame, which is not in the repo. Its pictures
show a real likeness, so keep <dir> out of the repo too.

    python gpt_redraw.py canvas <cut dir> <parts request.json> <dir> <part> [<part> ...]
    python gpt_redraw.py run    <dir> <part> <model> <quality> <prompt key> <tries>
    python gpt_redraw.py grid   <dir> <out.png> <item>[,<item> ...]

`canvas` builds each part's canvas as atlas-tool makes it (`rig_frame_parts.build`), from a local
copy of a kept cut (<cut dir>/<path after "rig-from-frame/">) and the launcher's parts request, and
writes <dir>/in/<part>.{cpu,seen,mask}.png. It prints every part's canvas print and made px, so a
local build can be matched against a live fill.

`run` is the torso's / head's remove pass on GPT Image: the part as the frame shows it (`seen`) on
white, scaled into a GPT size, with a mask whose transparent pixels are the made pixels grown by
REMOVE_REACH. Only the made pixels are pasted back (`after_of`, as the pipeline does). Each try
writes <dir>/out/<key>.{raw,after}.png and its seconds, token usage, estimated USD and `kept_of` to
<dir>/gpt.json.

`grid` puts pictures side by side: an item is `label=path`, or a run's key (<dir>/out/<key>.after.png).

The key is read from env OPENAI_IMAGE_API_KEY (else OPENAI_API_KEY) and never printed.
"""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "services" / "atlas-tool"), str(REPO / "services" / "_shared")]

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

import rig_frame_fill as F  # noqa: E402

COVERS = {
    "torso": ["upper_arm_l", "lower_arm_l", "shin_l", "thigh_l", "hand_r", "thigh_r", "upper_arm_r"],
    "head": ["prop_glasses", "hand_r"],
}
PROMPTS = {
    "torso": {
        "prod": F.prompt_for("torso", "standard", (), True, COVERS["torso"]),
        "brief": ("Remove the arm and hand crossing the chest; continue the black hoodie, the white shirt "
                  "and the chain naturally underneath; keep everything else identical."),
        "named": ("Edit only the transparent area of the mask. There, remove the arm, sleeve, hand and knee "
                  "that cross this black hoodie, and paint the hoodie's front and side behind them: the same "
                  "black fabric with its folds, the white shirt and the silver chain continuing naturally, "
                  "the same warm rim lighting and shading. Draw no arm, sleeve, elbow, hand or fingers "
                  "anywhere. Keep every other pixel, the outline and the white background identical."),
    },
    "head": {
        "prod": F.prompt_for("head", "standard", ("eyes", "brows", "nose"), True, COVERS["head"]),
        "brief": ("Remove the sunglasses and the hand at the chin; show the open eyes, eyebrows, nose "
                  "bridge, lips and chin naturally underneath with the same skin and lighting; keep "
                  "everything else identical."),
    },
}
# USD per 1M tokens (gpt-image-2.6-*, OpenAI's pricing page on 2026-12-07): an estimate, the bill is
# what counts.
PRICE = {"text_in": 5.0, "image_in": 8.0, "image_out": 30.0}
ENDPOINT = "https://api.openai.com/v1/images/edits"
TIMEOUT = 300


def canvas_cmd(cut: Path, request: Path, out: Path, parts: list[str]) -> None:
    import rig_frame_parts as P

    def get(key: str):
        p = cut / key.split("/rig-from-frame/", 1)[1]
        return p.read_bytes() if p.is_file() else None

    v = P.validate(json.loads(request.read_text()), sheet=False)
    made, _cut = P.build(v, project_prefix="borut/getting_hot", get=get)
    (out / "in").mkdir(parents=True, exist_ok=True)
    report = {}
    for n, img in made["images"].items():
        m = F.made_of(made, n)
        report[n] = {"print": F.canvas_print(img, made["known"][n]), "made": int(m.sum())}
        if n in parts:
            Image.fromarray(img).save(out / "in" / f"{n}.cpu.png")
            Image.fromarray(m.astype(np.uint8) * 255).save(out / "in" / f"{n}.mask.png")
            Image.fromarray(made["seen"][n]).save(out / "in" / f"{n}.seen.png")
    print(json.dumps(report))


def canvas(d: Path, part: str) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    img = np.array(Image.open(d / "in" / f"{part}.cpu.png").convert("RGBA"))
    seen = np.array(Image.open(d / "in" / f"{part}.seen.png").convert("RGBA"))
    made = np.array(Image.open(d / "in" / f"{part}.mask.png").convert("L")) > 127
    return img, seen, made


def gpt_size(h: int, w: int) -> tuple[int, int, int, int]:
    """The request's (W, H), one of GPT Image's fixed sizes, and the part scaled into it (w, h)."""
    W, H = (1024, 1024) if 0.8 <= w / h <= 1.25 else ((1024, 1536) if h > w else (1536, 1024))
    k = min(W / w, H / h)
    return W, H, round(w * k), round(h * k)


def png(a: np.ndarray, mode: str | None = None) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(a, mode).save(buf, "PNG")
    return buf.getvalue()


def request_pngs(d: Path, part: str) -> tuple[bytes, bytes, tuple]:
    """The picture (the part as the frame shows it, on white, centred) and the mask (transparent =
    edit: the made pixels grown by REMOVE_REACH), and where the part sits in them."""
    _img, seen, made = canvas(d, part)
    h, w = made.shape
    W, H, sw, sh = gpt_size(h, w)
    a = seen[..., 3:4].astype(np.float32) / 255.0
    rgb = seen[..., :3].astype(np.float32) * a + 255.0 * (1 - a)
    rgb = np.clip(np.rint(cv2.resize(rgb, (sw, sh), interpolation=cv2.INTER_CUBIC)), 0, 255)
    ox, oy = (W - sw) // 2, (H - sh) // 2
    page = np.full((H, W, 3), 255, np.uint8)
    page[oy:oy + sh, ox:ox + sw] = rgb.astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * F.REMOVE_REACH + 1,) * 2)
    edit = cv2.resize(cv2.dilate(made.astype(np.uint8), k), (sw, sh),
                      interpolation=cv2.INTER_NEAREST).astype(bool)
    mask = np.full((H, W, 4), 255, np.uint8)
    mask[oy:oy + sh, ox:ox + sw, 3][edit] = 0
    return png(page), png(mask, "RGBA"), (W, H, sw, sh, ox, oy)


def api_key() -> str:
    k = os.environ.get("OPENAI_IMAGE_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not k:
        sys.exit("No OPENAI_IMAGE_API_KEY (or OPENAI_API_KEY) in env.")
    return k


def multipart(fields: dict, files: dict) -> tuple[bytes, str]:
    b = uuid.uuid4().hex
    out = io.BytesIO()
    for k, v in fields.items():
        out.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (name, data) in files.items():
        out.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\n'
                  "Content-Type: image/png\r\n\r\n".encode() + data + b"\r\n")
    out.write(f"--{b}--\r\n".encode())
    return out.getvalue(), f"multipart/form-data; boundary={b}"


def edit(model: str, quality: str, prompt: str, image: bytes, mask: bytes,
         size: str) -> tuple[bytes, dict, float]:
    body, ctype = multipart({"model": model, "prompt": prompt, "quality": quality, "size": size, "n": "1"},
                            {"image": ("image.png", image), "mask": ("mask.png", mask)})
    req = urllib.request.Request(ENDPOINT, body, method="POST",
                                 headers={"Authorization": f"Bearer {api_key()}", "Content-Type": ctype})
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            got = json.loads(r.read())
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code}: {e.read().decode(errors='replace')[:800]}")
    return base64.b64decode(got["data"][0]["b64_json"]), got.get("usage") or {}, time.time() - t


def usd(usage: dict) -> float:
    d = usage.get("input_tokens_details") or {}
    return (d.get("text_tokens", 0) * PRICE["text_in"] + d.get("image_tokens", 0) * PRICE["image_in"]
            + usage.get("output_tokens", 0) * PRICE["image_out"]) / 1e6


def pasted(d: Path, part: str, raw: bytes, at: tuple) -> np.ndarray:
    img, _seen, made = canvas(d, part)
    W, H, sw, sh, ox, oy = at
    out = np.array(Image.open(io.BytesIO(raw)).convert("RGB"))
    if out.shape[:2] != (H, W):
        out = cv2.resize(out, (W, H), interpolation=cv2.INTER_AREA)
    return F.after_of(img, made, png(out[oy:oy + sh, ox:ox + sw]), remove=True)


def run_cmd(d: Path, part: str, model: str, quality: str, prompt: str, tries: int) -> None:
    image, mask, at = request_pngs(d, part)
    (d / "out").mkdir(exist_ok=True)
    (d / "out" / f"{part}.request.png").write_bytes(image)
    (d / "out" / f"{part}.request-mask.png").write_bytes(mask)
    log_path = d / "gpt.json"
    log = json.loads(log_path.read_text()) if log_path.is_file() else {}
    _img, seen, made = canvas(d, part)
    stem = f"{part}_{model}_{quality}_{prompt}_"
    done = sum(1 for k in log if k.startswith(stem))
    for i in range(done + 1, done + tries + 1):
        key = f"{stem}{i}"
        raw, usage, secs = edit(model, quality, PROMPTS[part][prompt], image, mask, f"{at[0]}x{at[1]}")
        (d / "out" / f"{key}.raw.png").write_bytes(raw)
        after = pasted(d, part, raw, at)
        Image.fromarray(after).save(d / "out" / f"{key}.after.png")
        log[key] = {"seconds": round(secs, 1), "usage": usage, "usd": round(usd(usage), 4),
                    "kept": round(F.kept_of(after, seen, made), 3)}
        print(key, json.dumps(log[key]))
        log_path.write_text(json.dumps(log, indent=1))


def on_white(a: np.ndarray) -> np.ndarray:
    if a.shape[2] == 3:
        return a
    al = a[..., 3:4].astype(np.float32) / 255.0
    return np.clip(a[..., :3] * al + 255 * (1 - al), 0, 255).astype(np.uint8)


def grid_cmd(d: Path, out: Path, items: list[str], height: int = 420) -> None:
    tiles = []
    for item in items:
        label, path = item.split("=", 1) if "=" in item else (item, str(d / "out" / f"{item}.after.png"))
        im = Image.fromarray(on_white(np.array(Image.open(path).convert("RGBA"))))
        im = im.resize((max(1, round(im.width * height / im.height)), height))
        tile = Image.new("RGB", (im.width, height + 22), "white")
        tile.paste(im, (0, 22))
        ImageDraw.Draw(tile).text((4, 4), label[:60], fill=(0, 0, 0))
        tiles.append(tile)
    sheet = Image.new("RGB", (sum(t.width for t in tiles) + 6 * (len(tiles) - 1), height + 22), (200,) * 3)
    x = 0
    for t in tiles:
        sheet.paste(t, (x, 0))
        x += t.width + 6
    sheet.save(out)


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "canvas":
        canvas_cmd(Path(args[0]), Path(args[1]), Path(args[2]), args[3:])
    elif cmd == "run":
        run_cmd(Path(args[0]), args[1], args[2], args[3], args[4], int(args[5]))
    elif cmd == "grid":
        grid_cmd(Path(args[0]), Path(args[1]), args[2].split(","))
    else:
        sys.exit(__doc__)
