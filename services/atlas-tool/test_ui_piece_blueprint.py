"""Offline guard for the DRAFT `qwen_ui_piece` blueprint (no R2, no ComfyUI).

Run:  PYTHONPATH=".:../_shared" python3 test_ui_piece_blueprint.py   (from services/atlas-tool)

One interface piece painted in the style of a reference (ADR-0016 section 3): the region's
shape ref is the piece, its style ref is the look. The graph has not run on a GPU, so nothing
here says how the art looks. ASCII only in the labels (cp1252 consoles).
"""
from __future__ import annotations

import json
import os
import sys
import tempfile

os.environ["ATLAS_STAGING"] = tempfile.mkdtemp(prefix="bp-ui-piece-")

from PIL import Image  # noqa: E402

import batch_atlas as ba  # noqa: E402
import blueprints  # noqa: E402
import cards  # noqa: E402
import model_provenance as mp  # noqa: E402

FAILED: list[str] = []
PASSED: list[str] = []

BP_ID = "qwen_ui_piece"
POSE = "qwen_character_pose"
SHAPE = "refs/ui/button.png"
STYLE = "refs/ui/style.png"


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


def test_manifest_and_graph() -> None:
    manifest, graph = _read(BP_ID, "blueprint.json"), _read(BP_ID, "workflow.json")
    blueprints.validate_against_graph(BP_ID, manifest, graph)
    pose = _read(POSE, "workflow.json")
    changed = sorted(f"{n}.{f}" for n in pose for f in pose[n]["inputs"]
                     if graph[n]["inputs"].get(f) != pose[n]["inputs"][f])
    check("the pose graph, with only its pictures, prompt and file prefix changed",
          (sorted(graph) == sorted(pose), changed),
          (True, ["13.filename_prefix", "14.image", "4.image", "6.prompt"]))
    check("the same models as the pose blueprint", manifest["models"],
          _read(POSE, "blueprint.json")["models"])
    check("the shape is image1 and the style is image2",
          (manifest["bindings"]["shape_ref"]["node"], graph["5"]["inputs"]["image"],
           graph["6"]["inputs"]["image1"], manifest["bindings"]["style_ref"]["node"],
           graph["15"]["inputs"]["image"], graph["6"]["inputs"]["image2"]),
          ("4", ["4", 0], ["5", 0], "14", ["14", 0], ["15", 0]))
    prompt = graph["6"]["inputs"]["prompt"]
    check("the baked prompt names both pictures and refuses text",
          [s in prompt for s in ("Picture 1", "Picture 2", "no text")], [True] * 3)
    prov = mp.provenance(graph, pipeline=BP_ID)
    check("a render is stamped clear", (prov["commercial"], prov["blocked_by"], prov["unknown"]),
          ("clear", [], []))


def test_the_runner_drives_it() -> None:
    src = ba.INPUT_DIR / SHAPE
    src.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (600, 200), 0)
    img.paste((255, 255, 255), (100, 50, 500, 150))
    img.save(src)
    region = {"name": "button", "prompt": "a wide button", "shape_ref": SHAPE,
              "style_ref": STYLE, "seed": 7}
    wf, out = ba.build_workflow_blueprint(region, {}, load(BP_ID))
    check("the style arrives as the picture itself", wf["14"]["inputs"]["image"], STYLE)
    shape = wf["4"]["inputs"]["image"]
    check("the piece arrives as the normalised silhouette", shape,
          "refs/_normalized/button.png")
    with Image.open(ba.INPUT_DIR / shape) as got:
        x0, y0, x1, y1 = got.convert("L").getbbox()
        check("...on a square 1024, at the piece's own proportions",
              (got.size, round((x1 - x0) / (y1 - y0), 1)), ((1024, 1024), 4.0))
    check("seed and prompt reach the graph, and the output is the SaveImage",
          (wf["11"]["inputs"]["seed"], wf["6"]["inputs"]["prompt"], out), (7, "a wide button", "13"))


def test_card() -> None:
    card = _read(BP_ID, "card.json")
    _, errors = cards.validate_card(card, bp_id=BP_ID, blueprint=load(BP_ID),
                                    builtin_keys={"atlas": [], "region": []})
    check("the card passes against its blueprint", errors, [])
    check("a rev-1 draft that needs both pictures",
          (card["status"], card["rev"], card["inputs"]["reference"], card["inputs"]["shape"]),
          ("draft", 1, "required", "required"))


if __name__ == "__main__":
    for fn in (test_manifest_and_graph, test_the_runner_drives_it, test_card):
        print(f"\n-- {fn.__name__}")
        fn()
    print(f"\n{len(PASSED)} passed, {len(FAILED)} failed")
    sys.exit(1 if FAILED else 0)
