"""Pose frames: an ordered list of Invisible Poser poses becomes the regions of one
animation (docs/design/invisible-poser.md §4).

Run:  PYTHONPATH=".;../_shared" py test_pose_frames.py   (from services/atlas-tool)

No R2, no ComfyUI. What is checked is what the Atlas Maker writes into a manifest and
why Invisible Flipbook then offers it as one clip; nothing here says how alike the
frames come out of the model.

ASCII only in the labels (cp1252 consoles).
"""
from __future__ import annotations

import json
import os
import sys
import tempfile

os.environ["ATLAS_STAGING"] = tempfile.mkdtemp(prefix="pose-frames-")

import batch_atlas as ba  # noqa: E402
import blueprints  # noqa: E402
import ui_server as ui  # noqa: E402

FAILED: list[str] = []
PASSED: list[str] = []

KNOWN = {i: f"refs/poses/{i}.png" for i in ("contact", "down", "pass", "up")}
CHARACTER = "refs/bear_master.png"


def check(label: str, got, want) -> None:
    ok = got == want
    print(f"{'ok  ' if ok else 'FAIL'} {label}"
          + ("" if ok else f"\n       got  {got!r}\n       want {want!r}"))
    (PASSED if ok else FAILED).append(label)


def frames(stem="bear_walk", ids=("contact", "down", "pass", "up"), ref=CHARACTER, seed="7",
           existing=()):
    return ui.pose_frame_regions(stem, list(ids), ref, seed, KNOWN, set(existing))


def test_the_regions() -> None:
    made = frames()
    check("one region per pose, numbered from 01 in the order given",
          [r["name"] for r in made],
          ["bear_walk_01", "bear_walk_02", "bear_walk_03", "bear_walk_04"])
    check("each on the pose blueprint, with its own pose",
          [(r["pipeline"], r["pose_ref"]) for r in made],
          [(ui.POSE_BLUEPRINT, KNOWN[i]) for i in ("contact", "down", "pass", "up")])
    check("the same character and the same seed on every frame",
          ({r["style_ref"] for r in made}, {r["seed"] for r in made}), ({CHARACTER}, {7}))
    check("a region holds nothing else (the packer owns its place)",
          sorted(made[0]), ["name", "pipeline", "pose_ref", "seed", "style_ref"])
    check("the order is the caller's, not the catalogue's",
          [r["pose_ref"] for r in frames(ids=("up", "contact"))],
          [KNOWN["up"], KNOWN["contact"]])
    check("a pose may be used twice (a held frame)",
          [r["pose_ref"] for r in frames(ids=("up", "up"))], [KNOWN["up"], KNOWN["up"]])
    blank = frames(seed="")
    check("a blank seed is one random seed shared by every frame",
          (len({r["seed"] for r in blank}), isinstance(blank[0]["seed"], int)), (1, True))
    many = ui.pose_frame_regions("a", ["up"] * 12, CHARACTER, "1", KNOWN, set())
    check("the numbers stay two wide, so they sort", (many[0]["name"], many[-1]["name"]),
          ("a_01", "a_12"))


def test_the_blueprint_takes_them() -> None:
    d = blueprints.BUNDLED_SRC / ui.POSE_BLUEPRINT
    bp = blueprints._load_blueprint(
        ui.POSE_BLUEPRINT, json.loads((d / "blueprint.json").read_text(encoding="utf-8")),
        json.loads((d / "workflow.json").read_text(encoding="utf-8")))
    check("the pose blueprint is bundled and binds both pictures",
          ("pose_ref" in bp["bindings"], "style_ref" in bp["bindings"]), (True, True))
    region = frames()[2]
    check("the runner takes the region's blueprint", ba.region_pipeline(region), ui.POSE_BLUEPRINT)
    wf, _ = ba.build_workflow_blueprint(region, {}, bp)
    b = bp["bindings"]
    check("...and gives it that frame's pose, the character and the shared seed",
          (wf[b["pose_ref"]["node"]]["inputs"]["image"],
           wf[b["style_ref"]["node"]]["inputs"]["image"],
           wf[b["seed"]["node"]]["inputs"]["seed"]),
          (KNOWN["pass"], CHARACTER, 7))


def test_flipbook_will_offer_them_as_one_clip() -> None:
    sys.path.insert(0, str(blueprints.BUNDLED_SRC.parents[1] / "sheet-tool"))
    import plist_import  # the Python twin of engine-flipbook's detectSequences
    names = [r["name"] for r in frames()] + ["logo"]
    runs = plist_import.detect_sequences(names)
    check("the frames are detected as one consecutively-numbered run named after the animation",
          [(r["stem"], r["frames"]) for r in runs],
          [("bear_walk", ["bear_walk_01", "bear_walk_02", "bear_walk_03", "bear_walk_04"])])


def test_refusals() -> None:
    def said(**kw) -> str:
        got = frames(**kw)
        return got if isinstance(got, str) else "made"
    check("no name", said(stem=" ")[:27], "Give the animation a name (")
    check("a name ending in a digit would be read as a frame number",
          "must not end in a digit" in said(stem="walk2"), True)
    check("no pose", said(ids=()), "Tick at least one pose.")
    check("a pose with no picture names it and says where to send it from",
          said(ids=("contact", "jump")),
          "No picture in this project for: jump. Send the pose from Invisible Poser first.")
    check("no character", said(ref=" ")[:26], "Pick the character picture")
    check("a seed that is not a number", said(seed="abc")[:27], "The seed is a whole number,")
    check("a frame name already in the atlas refuses the whole request",
          said(existing=("bear_walk_03",))[:34], "\u26a0 Region 'bear_walk_03' already ex")
    check("more poses than the cap",
          ui.pose_frame_regions("a", ["up"] * (ui.POSE_FRAMES_MAX + 1), CHARACTER, "1", KNOWN,
                                set()), f"At most {ui.POSE_FRAMES_MAX} poses in one go.")


def test_the_catalogue_follows_the_poser() -> None:
    folder = ui.INPUT_DIR / ba.POSE_REF_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    for i in ("up", "contact", "stray"):
        (folder / f"{i}.png").write_bytes(b"png")
    library = {"poses": [{"id": "contact", "name": "Contact"}, {"id": "no-picture", "name": "X"},
                         {"id": "up", "name": "Up"}]}
    real_get, real_pull = ui.storage.get, ui._pull_pose_refs
    ui._pull_pose_refs = lambda: None
    ui.storage.get = lambda key: json.dumps(library).encode() if key.endswith(
        "/poser/poses.json") else None
    try:
        check("poses come in the Poser's order with its names; one without a picture is left out; "
              "a picture the library does not name comes last",
              [(p["id"], p["name"], p["ref"]) for p in ui._pose_catalogue()],
              [("contact", "Contact", "refs/poses/contact.png"), ("up", "Up", "refs/poses/up.png"),
               ("stray", "stray", "refs/poses/stray.png")])

        def down(key):
            raise RuntimeError("R2")
        ui.storage.get = down
        check("with the library unreadable the pictures are still listed, by file name",
              [p["id"] for p in ui._pose_catalogue()], ["contact", "stray", "up"])
    finally:
        ui.storage.get, ui._pull_pose_refs = real_get, real_pull


if __name__ == "__main__":
    for fn in (test_the_regions, test_the_blueprint_takes_them,
               test_flipbook_will_offer_them_as_one_clip, test_refusals,
               test_the_catalogue_follows_the_poser):
        print(f"\n-- {fn.__name__}")
        fn()
    print(f"\n{len(PASSED)} passed, {len(FAILED)} failed")
    if FAILED:
        print("FAILED: " + ", ".join(FAILED))
    sys.exit(1 if FAILED else 0)
