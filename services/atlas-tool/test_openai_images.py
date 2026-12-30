"""Offline guard for the pictures atlas-tool asks OpenAI for itself (openai_images.py) and the
DRAFT `gpt_ui_piece` blueprint that uses it. No network: OpenAI's answer is made here.

Run:  PYTHONPATH=".:../_shared" python3 test_openai_images.py   (from services/atlas-tool)
"""
from __future__ import annotations

import base64
import io
import json
import os
import sys
import tempfile

os.environ["ATLAS_STAGING"] = tempfile.mkdtemp(prefix="openai-images-")
os.environ.pop("OPENAI_IMAGE_API_KEY", None)

from PIL import Image  # noqa: E402

import batch_atlas as ba  # noqa: E402
import blueprints  # noqa: E402
import cards  # noqa: E402
import openai_images as oi  # noqa: E402
import rig_frame_fill as F  # noqa: E402

FAILED: list[str] = []
PASSED: list[str] = []

BP_ID = "gpt_ui_piece"
SHAPE, STYLE = "refs/ui/button.png", "refs/ui/style.png"
REGION = {"name": "button", "prompt": "a wide button", "pipeline": BP_ID,
          "shape_ref": SHAPE, "style_ref": STYLE}
KEY = "test-key"


def check(label: str, got, want) -> None:
    ok = got == want
    print(f"{'ok  ' if ok else 'FAIL'} {label}"
          + ("" if ok else f"\n       got  {got!r}\n       want {want!r}"))
    (PASSED if ok else FAILED).append(label)


def _read(bp_id: str, name: str) -> dict:
    return json.loads((blueprints.BUNDLED_SRC / bp_id / name).read_text(encoding="utf-8"))


def load(bp_id: str) -> dict:
    bp = blueprints._load_blueprint(bp_id, _read(bp_id, "blueprint.json"),
                                    _read(bp_id, "workflow.json"))
    assert bp is not None, bp_id
    return bp


def stage() -> None:
    for ref, colour in ((SHAPE, (255, 255, 255)), (STYLE, (200, 30, 30))):
        path = ba.INPUT_DIR / ref
        path.parent.mkdir(parents=True, exist_ok=True)
        img = Image.new("RGB", (300, 300), 0)
        img.paste(colour, (50, 100, 250, 200))
        img.save(path)


def no_comfy(*_a, **_k):
    raise AssertionError("a ComfyUI was asked")


def test_blueprint() -> None:
    manifest, graph = _read(BP_ID, "blueprint.json"), _read(BP_ID, "workflow.json")
    blueprints.validate_against_graph(BP_ID, manifest, graph)
    qwen = _read("qwen_ui_piece", "workflow.json")
    check("the same words as qwen_ui_piece", graph["6"]["inputs"]["prompt"],
          qwen["6"]["inputs"]["prompt"])
    check("the shape is picture 1 and the style picture 2", oi.pictures(graph),
          ["ui_piece_shape.png", "style_reference.png"])
    check("only a blueprint that says so is sent to OpenAI",
          (oi.is_openai(load(BP_ID)), oi.is_openai(load("qwen_ui_piece")),
           oi.is_openai(load("gpt_image")), oi.is_openai(None)), (True, False, False, False))
    _, errors = cards.validate_card(_read(BP_ID, "card.json"), bp_id=BP_ID, blueprint=load(BP_ID),
                                    builtin_keys={"atlas": [], "region": []})
    check("the card passes against its blueprint", errors, [])


def test_paid() -> None:
    check("each render of it is a paid call, a Qwen one is not",
          [ba.paid_per_call({"name": "x", "pipeline": p})
           for p in (BP_ID, "gpt_image", "qwen_ui_piece", "sdxl")], [True, True, False, False])


def test_render() -> None:
    stage()
    asked: list = []
    red = io.BytesIO()
    Image.new("RGB", (1024, 1024), (200, 30, 30)).save(red, "PNG")

    def answer(_self, req):
        asked.append(req)
        return {"data": [{"b64_json": base64.b64encode(red.getvalue()).decode()}],
                "usage": {"input_tokens": 11, "output_tokens": 22}}

    F.OpenAI._call = answer
    for name in ("assert_nodes_installed", "assert_graph_models_present", "comfy_post",
                 "_upload_workflow_refs", "_run_region_serverless"):
        setattr(ba, name, no_comfy)

    try:
        ba.run_region(dict(REGION), {}, "", "client")
        said = ""
    except RuntimeError as e:
        said = str(e)
    check("with no key it says which one, and asks nothing",
          ("OPENAI_IMAGE_API_KEY" in said, len(asked)), (True, 0))

    os.environ["OPENAI_IMAGE_API_KEY"] = KEY
    img = ba.run_region(dict(REGION), {}, "", "client")
    ba.run_region(dict(REGION), {}, "", "client")
    req, body = asked[0], asked[0].data
    check("one call a render, to the edit endpoint", (len(asked), req.full_url),
          (2, "https://api.openai.com/v1/images/edits"))
    check("two pictures, the words, the model and one picture back",
          (body.count(b'name="image[]"'), b"a wide button" in body,
           b"gpt-image-2.6-sunburst" in body, b'name="n"\r\n\r\n1\r\n' in body), (2, True, True, True))
    check("the key is in the header only", (req.get_header("Authorization"), KEY.encode() in body),
          (f"Bearer {KEY}", False))
    saved = sorted(p.name for p in ba.BATCH_DIR.glob("button_*.png"))
    check("each picture is a new variant", (img.size, saved),
          ((1024, 1024), ["button_00001_.png", "button_00002_.png"]))
    with Image.open(ba.BATCH_DIR / saved[0]) as got:
        graph = json.loads(got.info["prompt"])
    check("...with its graph in it, and never the key",
          (graph["6"]["inputs"]["prompt"], KEY in json.dumps(graph)), ("a wide button", False))
    check("...and its licence stamp beside it",
          (ba.BATCH_DIR / "button_00001_.provenance.json").is_file(), True)

    F.OpenAI._call = lambda _self, _req: {"data": []}
    try:
        ba.run_region(dict(REGION), {}, "", "client")
        said = ""
    except RuntimeError as e:
        said = str(e)
    check("an answer with no picture stops the run", said, "OpenAI answered no picture")


GPT_REGION = {"name": "coin", "pipeline": "gpt_image", "gpt_prompt": "make it gold",
              "style_ref": STYLE}


def _gpt(**settings) -> tuple[dict, dict | None]:
    wf = ba.build_workflow_gpt(dict(GPT_REGION, **settings), {})
    return wf, ba.gpt_cutout_graph(wf, "refs/_gpt/x.png")


def test_builtin_graph() -> None:
    stage()
    wf, rest = _gpt()
    ask = wf["15"]["inputs"]
    check("by default it is a transparent picture from a live model, and no ComfyUI runs",
          (ask["model"], ask["background"], rest), ("gpt-image-2.6-sunburst", "transparent", None))
    check("...at the reference's own shape",
          (ask["size"], ask["custom_width"], ask["custom_height"]), ("Custom", 1024, 1024))
    check("a model OpenAI has shut down is replaced",
          [_gpt(gpt_image_model=m)[0]["15"]["inputs"]["model"]
           for m in ("gpt-image-1", "gpt-image-1.5", "gpt-image-2")],
          ["gpt-image-2.6-sunburst", "gpt-image-2.6-sunburst", "gpt-image-2"])
    wf, rest = _gpt(gpt_image_model="gpt-image-2")
    check("gpt-image-2 is asked for an opaque picture, and cut out",
          (wf["15"]["inputs"]["background"],
           {k: n["class_type"] for k, n in (rest or {}).items()}),
          ("opaque", {"15": "LoadImage", "17": "SaveImage", "18": "SplitImageWithAlpha",
                      "16": "RMBG"}))
    check("gpt_rembg off keeps an opaque picture whole",
          _gpt(gpt_image_background="opaque", gpt_rembg="off")[1], None)


def test_builtin_render() -> None:
    stage()
    os.environ["OPENAI_IMAGE_API_KEY"] = KEY
    asked, sent = [], []
    made = io.BytesIO()
    Image.new("RGBA", (1024, 1024), (200, 30, 30, 255)).save(made, "PNG")

    def answer(_self, req):
        asked.append(req)
        return {"data": [{"b64_json": base64.b64encode(made.getvalue()).decode()}], "usage": {}}

    def runpod(region, wf, provenance=None):
        sent.append((wf, ba._serverless_workflow_images(json.loads(json.dumps(wf))), provenance))
        return Image.new("RGBA", (8, 8))

    F.OpenAI._call = answer
    ba.COMFY_TRANSPORT = "serverless"
    ba.assert_nodes_installed = ba.assert_graph_models_present = lambda _wf: None
    ba._run_region_serverless = runpod

    ba.run_region(dict(GPT_REGION), {}, "", "client")
    body = asked[0].data
    check("a transparent picture is OpenAI's alone",
          (len(asked), len(sent), b'name="background"\r\n\r\ntransparent' in body,
           b'name="size"\r\n\r\n1024x1024' in body,
           (ba.BATCH_DIR / "coin_00001_.png").is_file()), (1, 0, True, True, True))

    ba.run_region(dict(GPT_REGION, gpt_image_model="gpt-image-2"), {}, "", "client")
    graph, images, prov = sent[0]
    check("an opaque one goes to RunPod for the cutout only",
          (len(asked), len(sent), "OpenAIGPTImage1" in json.dumps(graph), KEY in json.dumps(graph)),
          (2, 1, False, False))
    with Image.open(io.BytesIO(base64.b64decode(images[0]["image"]))) as got:
        check("...with OpenAI's picture in the job", (len(images), got.size), (1, (1024, 1024)))
    check("...stamped with both models",
          sorted(m["value"] for m in prov["models"]), ["RMBG-2.0", "gpt-image-2"])
    check("...and the staged picture is gone",
          list((ba.INPUT_DIR / "refs" / "_gpt").iterdir()), [])


if __name__ == "__main__":
    blueprints.get_blueprint = lambda bp_id: load(bp_id)
    for fn in (test_blueprint, test_paid, test_render, test_builtin_graph, test_builtin_render):
        print(f"\n-- {fn.__name__}")
        fn()
    print(f"\n{len(PASSED)} passed, {len(FAILED)} failed")
    sys.exit(1 if FAILED else 0)
