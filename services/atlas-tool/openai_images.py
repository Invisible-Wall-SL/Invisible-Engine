"""Pictures made by OpenAI's GPT Image with atlas-tool's own key, not through ComfyUI.

The built-in `gpt_image` pipeline and every blueprint whose manifest says `"runner": "openai"` are
rendered here. Its graph still states the
render in ComfyUI's shape (LoadImage nodes into one OpenAIGPTImage1 node), so bindings, params,
the licence stamp and the exported workflow work as they do for every blueprint; what the graph
names is sent to OpenAI's image edit endpoint instead of to a ComfyUI. No comfy.org credit and no
GPU is used. The key is `OPENAI_IMAGE_API_KEY`, the one the Rigger's redraw reads.

Every picture is paid. A busy or failed answer (429, 5xx) and a dropped connection are sent again, up
to three times in all (`rig_frame_fill.OpenAI._call`); a refusal is not.
"""
from __future__ import annotations

import base64
import io
import json
import uuid
from pathlib import Path
from urllib.request import Request

from PIL import Image, PngImagePlugin

RUNNER = "openai"
NODE = "OpenAIGPTImage1"


def is_openai(blueprint: dict | None) -> bool:
    return ((blueprint or {}).get("meta") or {}).get("runner") == RUNNER


def _image_node(graph: dict) -> dict:
    found = [n for n in graph.values() if n.get("class_type") == NODE]
    if len(found) != 1:
        raise RuntimeError(f"An OpenAI blueprint has exactly one {NODE} node; this one has {len(found)}.")
    return found[0]["inputs"]


def pictures(graph: dict) -> list[str]:
    """The refs the image node is fed, in the order the prompt counts them: a batch's `image1`
    before its `image2`."""
    out: list[str] = []

    def walk(link) -> None:
        node = graph[str(link[0])]
        if node.get("class_type") == "LoadImage":
            out.append(node["inputs"]["image"])
            return
        for _name, value in sorted(node["inputs"].items()):
            if isinstance(value, list):
                walk(value)

    walk(_image_node(graph)["image"])
    return out


def _multipart(fields: dict, files: list[Path]) -> tuple[bytes, str]:
    b = uuid.uuid4().hex
    body = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
                    for k, v in fields.items())
    for i, path in enumerate(files, 1):
        png = io.BytesIO()
        with Image.open(path) as img:
            img.convert("RGB").save(png, "PNG")
        body += (f'--{b}\r\nContent-Disposition: form-data; name="image[]"; filename="picture{i}.png"\r\n'
                 "Content-Type: image/png\r\n\r\n").encode() + png.getvalue() + b"\r\n"
    return body + f"--{b}--\r\n".encode(), f"multipart/form-data; boundary={b}"


def render(graph: dict, files: dict[str, Path]) -> tuple[bytes, dict]:
    """The picture `graph` states, as PNG with the graph in it as ComfyUI saves it, and what it used.
    `files` is where each ref the graph loads is."""
    # Here, not at the top: it brings OpenCV and the rig modules, which no other render needs.
    import rig_frame_fill as F

    key = F.openai_key()
    if not key:
        raise RuntimeError(f"atlas-tool has no OpenAI key: an admin sets {F.OPENAI_KEY_ENV} on the "
                           "atlas-tool service.")
    node = _image_node(graph)
    size = node["size"]
    if size == "Custom":
        size = f"{node['custom_width']}x{node['custom_height']}"
    fields = {"model": node["model"], "quality": node["quality"], "size": size, "n": 1,
              "prompt": node["prompt"]}
    if node.get("background") in ("opaque", "transparent"):
        fields |= {"background": node["background"], "output_format": "png"}
    body, kind = _multipart(fields,
                            [files[ref] for ref in pictures(graph)])
    got = F.OpenAI()._call(Request(f"{F.OPENAI_BASE}/images/edits", data=body, method="POST", headers={
        "Authorization": f"Bearer {key}", "Content-Type": kind}))
    try:
        blob = base64.b64decode(got["data"][0]["b64_json"])
        picture = Image.open(io.BytesIO(blob))
        picture.load()
    except (KeyError, IndexError, TypeError, ValueError, OSError) as e:
        raise RuntimeError("OpenAI answered no picture") from e
    info = PngImagePlugin.PngInfo()
    info.add_text("prompt", json.dumps(graph))
    out = io.BytesIO()
    picture.save(out, "PNG", pnginfo=info)
    used = got.get("usage") or {}
    return out.getvalue(), {"inputTokens": int(used.get("input_tokens") or 0),
                            "outputTokens": int(used.get("output_tokens") or 0)}
