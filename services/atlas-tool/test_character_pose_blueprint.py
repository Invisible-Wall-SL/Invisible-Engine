"""Offline guard for the DRAFT `qwen_character_pose` blueprint (no R2, no ComfyUI).

Run:  PYTHONPATH=".;../_shared" py test_character_pose_blueprint.py   (from services/atlas-tool)

A character redrawn in the pose of a posing dummy (docs/design/invisible-poser.md, P2):
the region's reference is the character, its `pose_ref` is a picture saved in Invisible
Poser, and the graph gives the edit model both.

WHAT THIS CAN AND CANNOT SAY. The graph has never run on a GPU, and no test here makes
it run, so nothing here says how well a character follows a pose. What is checked is
everything that can be read without one:

  * the manifest and its card pass the tool's own validators;
  * the graph is closed, names no node class the bundled Qwen graphs do not already
    name, and exactly ONE node input they do not: `image2` of
    `TextEncodeQwenImageEditPlus`, which is the point of the blueprint;
  * it is `qwen_character_facing` plus the pose picture and nothing else, so what is
    learnt on a GPU about one holds for the other;
  * every model it loads is declared and reads `clear` in the licence registry;
  * the runner drives it as the design says: the character arrives on image1 and the
    pose on image2, each as the picture itself, the pose never falls back to the
    character's reference, and a region with no pose is refused with words that say
    where to pick one.

ASCII only in the labels (cp1252 consoles).
"""
from __future__ import annotations

import json
import os
import sys
import tempfile

os.environ["ATLAS_STAGING"] = tempfile.mkdtemp(prefix="bp-pose-")

import batch_atlas as ba  # noqa: E402
import blueprints  # noqa: E402
import cards  # noqa: E402
import model_provenance as mp  # noqa: E402

FAILED: list[str] = []
PASSED: list[str] = []

BP_ID = "qwen_character_pose"
FACING = "qwen_character_facing"
SIBLINGS = ("qwen_bust_face", "qwen_bust_face_variant", FACING)
POSE = "refs/poses/walk.png"
NEXT_STAGE = "wan22_i2v_flipbook"


def check(label: str, got, want) -> None:
    ok = got == want
    print(f"{'ok  ' if ok else 'FAIL'} {label}"
          + ("" if ok else f"\n       got  {got!r}\n       want {want!r}"))
    (PASSED if ok else FAILED).append(label)


def _read(bp_id: str, name: str) -> dict:
    return json.loads((blueprints.BUNDLED_SRC / bp_id / name).read_text(encoding="utf-8"))


def load(bp_id: str) -> dict:
    """A bundled blueprint as the library loads it."""
    bp = blueprints._load_blueprint(bp_id, _read(bp_id, "blueprint.json"),
                                    _read(bp_id, "workflow.json"))
    assert bp is not None, bp_id
    return bp


def is_wire(v) -> bool:
    return isinstance(v, list) and len(v) == 2 and isinstance(v[0], str)


def dangling_wires(graph: dict) -> list[str]:
    return sorted(f"{nid}.{field} -> {v[0]}"
                  for nid, node in graph.items()
                  for field, v in node["inputs"].items()
                  if is_wire(v) and v[0] not in graph)


def named_inputs(graphs) -> dict[str, set]:
    """class_type -> every input name the given graphs use on it."""
    out: dict[str, set] = {}
    for graph in graphs:
        for node in graph.values():
            out.setdefault(node["class_type"], set()).update(node["inputs"])
    return out


def test_manifest_and_graph() -> None:
    manifest, graph = _read(BP_ID, "blueprint.json"), _read(BP_ID, "workflow.json")
    blueprints.validate_against_graph(BP_ID, manifest, graph)
    check("passes the upload validator against its own graph", manifest["id"], BP_ID)
    check("an image blueprint, bundled, with no custom node",
          (manifest["kind"], manifest["author"], manifest["custom_nodes"]),
          ("image", blueprints.BUNDLED_AUTHOR, []))
    check("the description says it has not run",
          manifest["description"].startswith("DRAFT, never run on a GPU."), True)
    check("every wire lands on a node", dangling_wires(graph), [])

    known = named_inputs(load(s)["graph"] for s in SIBLINGS)
    mine = named_inputs([graph])
    check("no node class the bundled Qwen graphs do not already use",
          sorted(set(mine) - set(known)), [])
    check("one node input the bundled Qwen graphs do not already use: the second image",
          sorted(f"{cls}.{name}" for cls, names in mine.items()
                 for name in names - known.get(cls, set())),
          ["TextEncodeQwenImageEditPlus.image2"])


def test_it_is_the_facing_graph_plus_the_pose() -> None:
    mine, facing = load(BP_ID)["graph"], load(FACING)["graph"]
    check("two nodes more than the facing graph: the pose LoadImage and its scale",
          {n: mine[n]["class_type"] for n in sorted(set(mine) - set(facing))},
          {"14": "LoadImage", "15": "FluxKontextImageScale"})
    check("no facing node is gone", sorted(set(facing) - set(mine)), [])
    changed = {}
    for nid, node in facing.items():
        for field in set(node["inputs"]) | set(mine[nid]["inputs"]):
            if node["inputs"].get(field) != mine[nid]["inputs"].get(field):
                changed.setdefault(nid, []).append(field)
    check("...and the only inputs that differ are image2, the prompt and the file prefix",
          {n: sorted(f) for n, f in changed.items()},
          {"6": ["image2", "prompt"], "7": ["image2"], "13": ["filename_prefix"]})
    check("the pose conditions the positive AND the negative encode, scaled like the character",
          ([mine[n]["inputs"]["image2"] for n in ("6", "7")], mine["15"]["inputs"]["image"]),
          ([["15", 0], ["15", 0]], ["14", 0]))
    prompt = mine["6"]["inputs"]["prompt"]
    check("the baked prompt names both pictures the way the encoder tags them",
          ("Picture 1" in prompt, "Picture 2" in prompt), (True, True))


def test_the_still_is_square_whatever_the_reference() -> None:
    bp = load(BP_ID)
    graph = bp["graph"]
    latent = graph[graph["11"]["inputs"]["latent_image"][0]]
    check("the sampler's latent is an empty one, not the encoded reference",
          (latent["class_type"], sorted(n["class_type"] for n in graph.values()
                                        if n["class_type"] == "VAEEncode")),
          ("EmptySD3LatentImage", []))
    check("...a square 1024", (latent["inputs"]["width"], latent["inputs"]["height"]),
          (1024, 1024))
    check("the reference conditions the positive AND the negative encode",
          [graph[n]["inputs"]["image1"] for n in ("6", "7")], [["5", 0], ["5", 0]])
    check("...and comes from the bound LoadImage",
          (graph["5"]["inputs"]["image"], graph["4"]["class_type"]), (["4", 0], "LoadImage"))


def test_bindings() -> None:
    bp = load(BP_ID)
    b = bp["bindings"]
    check("roles bound", sorted(b), ["output", "pose_ref", "positive", "seed", "style_ref"])
    check("the pose has its own LoadImage, not the character's",
          (b["pose_ref"], b["style_ref"]),
          ({"node": "14", "field": "image"}, {"node": "4", "field": "image"}))
    check("positive is the edit instruction", b["positive"], {"node": "6", "field": "prompt"})
    check("seed is the sampler's", b["seed"], {"node": "11", "field": "seed"})
    check("output is the SaveImage", bp["graph"][b["output"]["node"]]["class_type"], "SaveImage")
    # shape_ref on the same LoadImage would be written second and send a
    # grayscale silhouette instead of the character (lessons/atlas.md).
    check("the reference is bound once, as style_ref", "shape_ref" in b, False)
    check("width/height are deliberately unbound", ("width" in b, "height" in b), (False, False))
    check("params drive the sampler only",
          [(p["key"], p["node"], p["field"]) for p in bp["params"]],
          [("steps", "11", "steps"), ("cfg", "11", "cfg")])


def test_models_are_declared_and_clear() -> None:
    manifest, graph = _read(BP_ID, "blueprint.json"), _read(BP_ID, "workflow.json")
    derived = sorted(m["filename"] for m in blueprints.derive_models_from_graph(graph))
    declared = sorted(m["filename"] for m in manifest["models"])
    check("models[] is exactly what the graph loads", declared, derived)
    check("every declared model can be fetched by name",
          [m["filename"] for m in manifest["models"]
           if not all(m.get(k) for k in ("url", "save_path", "base", "filename"))], [])
    check("every model is in the licence registry as clear",
          {f: (mp.lookup(f) or {}).get("commercial") for f in declared},
          {f: "clear" for f in declared})
    prov = mp.provenance(graph, pipeline=BP_ID)
    check("a render is stamped clear, nothing blocked or unknown",
          (prov["commercial"], prov["blocked_by"], prov["unknown"]), ("clear", [], []))
    sibling = {m["filename"]: m for m in _read(FACING, "blueprint.json")["models"]}
    check("the same files, from the same place, as the bundled edit blueprint",
          {m["filename"]: (m["url"], m["save_path"]) for m in manifest["models"]},
          {f: (m["url"], m["save_path"]) for f, m in sibling.items()})


def test_the_runner_drives_it() -> None:
    bp = load(BP_ID)
    style = {"positive_prefix": "Keep the same bear",
             "positive_suffix": "plain flat light grey background",
             "negative": "blurry"}
    region = {"name": "bear_e", "prompt": "Turn the character to face right",
              "style_ref": "batch/bear_se_00001_.png", "pose_ref": POSE, "seed": 7}
    real = (ba.GEN_WIDTH, ba.GEN_HEIGHT)
    ba.GEN_WIDTH, ba.GEN_HEIGHT = 512, 768
    try:
        wf, out = ba.build_workflow_blueprint(region, style, bp, {"steps": 500})
    finally:
        ba.GEN_WIDTH, ba.GEN_HEIGHT = real
    check("the prompt is the atlas's framing around the region's view instruction",
          wf["6"]["inputs"]["prompt"],
          "Keep the same bear, Turn the character to face right, "
          "plain flat light grey background")
    check("the negative encode stays empty (no negative role)", wf["7"]["inputs"]["prompt"], "")
    check("the reference arrives as the picture itself", wf["4"]["inputs"]["image"],
          "batch/bear_se_00001_.png")
    check("the pose arrives as the picture itself, on its own node", wf["14"]["inputs"]["image"],
          POSE)
    no_pose = {k: v for k, v in region.items() if k != "pose_ref"}
    try:
        ba.build_workflow_blueprint(no_pose, style, bp)
        said = "rendered"
    except RuntimeError as e:
        said = str(e)
    check("a region with no pose is refused, and told where to pick one",
          ("bear_e" in said, "Advanced" in said, "Invisible Poser" in said), (True, True, True))
    check("a pose is never taken from the character's reference",
          ba.build_workflow_blueprint(
              {**no_pose, "pose_ref": "  "}, style, load(FACING))[0]["4"]["inputs"]["image"],
          "batch/bear_se_00001_.png")
    check("a blueprint that binds no pose ignores a region's pose",
          sorted(n for n, node in ba.build_workflow_blueprint(region, style, load(FACING))[0].items()
                 if node["inputs"].get("image") == POSE), [])
    check("the region's seed reaches the sampler", wf["11"]["inputs"]["seed"], 7)
    check("the atlas's generation size does not reach the latent",
          (wf["8"]["inputs"]["width"], wf["8"]["inputs"]["height"]), (1024, 1024))
    check("an override is clamped into the param's range, the other keeps its default",
          (wf["11"]["inputs"]["steps"], wf["11"]["inputs"]["cfg"]), (50, 2.5))
    check("the variant is filed under the region's name",
          (out, wf["13"]["inputs"]["filename_prefix"].endswith("/batch/bear_e")), ("13", True))
    check("the bundled graph is not mutated",
          (bp["graph"]["6"]["inputs"]["prompt"].startswith("Redraw the character from Picture 1"),
           bp["graph"]["14"]["inputs"]["image"]), (True, "pose_picture.png"))


def test_a_pose_picture_is_read_fresh() -> None:
    launcher = (blueprints.BUNDLED_SRC.parents[2] / "apps" / "launcher-api" / "src" / "lib"
                / "server" / "poseStorage.ts").read_text(encoding="utf-8")
    check("the launcher writes pose pictures to the folder this tool reads them from",
          f"export const POSE_PICTURE_FOLDER = '{ba.POSE_REF_FOLDER}';" in launcher, True)
    check("Invisible Poser's folder is a pose ref, with or without input/",
          [ba._is_pose_ref(p) for p in (POSE, "input/" + POSE, "refs\\poses\\a.png")],
          [True, True, True])
    check("...and nothing else is",
          [ba._is_pose_ref(p) for p in ("refs/poses.png", "refs/flipbook/a.png",
                                        "sheets/refs/poses/a.png", "")],
          [False, False, False, False])
    staged = ba.INPUT_DIR / POSE
    staged.parent.mkdir(parents=True, exist_ok=True)
    staged.write_bytes(b"old pose")
    asked: list = []
    real = ba._hydrate_from_r2_by_name

    def pull(name, r2_key=None):
        asked.append(r2_key)
        staged.write_bytes(b"new pose")
        return staged
    ba._hydrate_from_r2_by_name = pull
    try:
        got = ba._locate_ref_in_staging(POSE)
        check("a staged pose picture is still fetched again by its key",
              (asked, got.read_bytes()), (["input/" + POSE], b"new pose"))
        ba._hydrate_from_r2_by_name = lambda name, r2_key=None: None
        check("...and R2 being down falls back to the staged copy",
              ba._locate_ref_in_staging(POSE), got)
    finally:
        ba._hydrate_from_r2_by_name = real


def test_one_region_can_use_it() -> None:
    import ui_server as ui
    real = ui.blueprints.list_blueprints
    asked: list = []

    def library(kind=None):
        asked.append(kind)
        return [{"id": BP_ID}, {"id": "sdxl"}, {"id": "a_blueprint"}]
    ui.blueprints.list_blueprints = library
    try:
        check("a region's Pipeline offers inherit, the built-ins, then the image blueprints",
              (ui._region_pipeline_options(""), asked),
              (["", "sdxl", "flux", "gpt_image", "a_blueprint", BP_ID], ["image"]))
        check("a stored blueprint the library no longer has stays selectable",
              ui._region_pipeline_options("Gone")[-1], "gone")

        def down(kind=None):
            raise RuntimeError("R2")
        ui.blueprints.list_blueprints = down
        check("...and so does the region's own when the library cannot be read",
              ui._region_pipeline_options(BP_ID), ["", "sdxl", "flux", "gpt_image", BP_ID])
    finally:
        ui.blueprints.list_blueprints = real
    real_pipe = ba.PIPELINE
    ba.PIPELINE = "sdxl"
    try:
        check("the runner takes the region's blueprint over the project's pipeline",
              (ba.region_pipeline({"pipeline": BP_ID}), ba.region_pipeline({})), (BP_ID, "sdxl"))
    finally:
        ba.PIPELINE = real_pipe


def test_card() -> None:
    bp = load(BP_ID)
    card = _read(BP_ID, "card.json")
    _, errors = cards.validate_card(card, bp_id=BP_ID, blueprint=bp,
                                    builtin_keys={"atlas": [], "region": []})
    check("the card passes against its blueprint", errors, [])
    check("it ships as a rev-1 draft", (card["status"], card["rev"]), ("draft", 1))
    check("licence ok is what the registry says of its graph",
          (card["licence"], mp.provenance(bp["graph"], pipeline=BP_ID)["commercial"]),
          ("ok", "clear"))
    check("its timings are a guess, and it says so", card["gpu"]["source"], "guess")
    check("the still is opaque at the latent's size",
          (card["outputs"]["alpha"], card["outputs"]["fixedPx"]),
          (False, bp["graph"]["8"]["inputs"]["width"]))
    nxt = load(NEXT_STAGE)
    check("the stage it hands to is a bundled video blueprint that takes a still",
          (card["chain"]["precedes"], nxt["meta"]["kind"], "style_ref" in nxt["bindings"]),
          ([NEXT_STAGE], "video", True))


if __name__ == "__main__":
    for fn in (test_manifest_and_graph, test_the_still_is_square_whatever_the_reference,
               test_it_is_the_facing_graph_plus_the_pose, test_bindings,
               test_models_are_declared_and_clear, test_the_runner_drives_it,
               test_a_pose_picture_is_read_fresh, test_one_region_can_use_it, test_card):
        print(f"\n-- {fn.__name__}")
        fn()
    print(f"\n{len(PASSED)} passed, {len(FAILED)} failed")
    if FAILED:
        print("FAILED: " + ", ".join(FAILED))
    sys.exit(1 if FAILED else 0)
