"""Frame to rig F3: the GPU redraw of what each part hides (docs/design/frame-to-rig.md §4.4, §12 F3).

🦴 Create rig fills what a part hides on the CPU (`rig_frame_parts.cpu_fill`): its outline kept, its
inside a smear past the seams. This redraws that area with Qwen-Image-Edit-2509 (Apache-2.0, the T6
blueprints' model) through ComfyUI, one masked pass per part, and keeps each result beside the cut,
for the author to take or leave per part (`rig_frame_parts.run`'s `gpu`):

1. **The canvases are the parts job's own** (`rig_frame_parts.build` on the same request): each part
   made whole on its canvas, turned to its bone's rest. Its made pixels — what it covers that the
   frame does not show — are what the redraw paints; the frame's own pixels and the silhouette stay.
2. **One pass per part, the part alone** (§4.4: with the frame around a hole the model draws the
   occluder back into it): the part on white scaled to LONG_SIDE, what it covers shown as one flat
   HOLE colour, the latent started from the CPU fill there, that area grown GROW px as the latent
   noise mask, denoised DENOISE of the way, and an instruction per kind of part naming the HOLE
   colour as where the part is hidden. The head is a face drawn, not a part continued: its
   instruction says it wears no eyewear and names the features the cut says it hides (kept in its
   record as `hides`), and its hidden areas are noised deeper in their core (`core_of`). The edit
   model copies its reference picture inside the mask: shown a grey hole it gave the grey back (the
   first real run), shown the CPU fill it gave the CPU fill back (the owner's frame, 2026-12-02). So
   the reference shows nothing there to copy, and only the latent carries the CPU fill's colours; a
   cast of HOLE the model leaves is taken out after the pass (`decast`). The torso and the head are
   the exception (`removes`): shown a hole the shape of the arm folded over the torso, or of the hand
   at the chin, the model drew the arm and a finger back, so each is shown what covers it as the
   frame shows it, told to remove it by name (`covers`) and redrawn there from pure noise, the
   occluder's outline left round the hole with it (REMOVE_REACH). A remove pass that draws back what
   it was told to remove (`kept_of`; the torso's: an arm or a sleeve SAM 3.1 finds in what it painted,
   checked in the same graph, `armed_of`), or paints the background where the part goes on (`ended_of`),
   is made again from another seed, up to REMOVE_TRIES passes, the best that removed it taken; a
   part each of whose passes draws it back fails, on its CPU fill. Every redraw is `blended` into the
   frame's own pixels round what it makes, never pasted onto the made pixels alone.
   **High detail** (`quality: "detail"`, 🎨's choice; Standard stays the default): a pass per padded
   crop round each hidden area (`plan_crops`) rather than one per part, each scaled up a whole number
   of times to about 1 MP, stitched back at the part's own size and matched to its detail
   (`detail_after`). A part's passes run in turn, each recorded like a Standard one; its picture is
   stitched once the last is in.
   **Patch fill** (`quality: "patch"`): no model at all. The made pixels are filled on the CPU with
   patches of the part's own pixels (`rig_frame_fill_patch`, OpenCV's shift-map), each part in a child
   process stopped at PATCH_TIMEOUT_SECONDS. It is crisp where Telea smears; it is kept and taken per
   part like a GPU redraw (`<part>.gpu.png`). The GPU's real runs, inpainting models included, found
   nothing better: an edit model redraws what its reference shows, and FLUX.2 klein and Qwen-Image
   base inpainting paint the background into a hole beside the silhouette (§12 F3).
3. **Queued and resumed, never waited on in a request.** `start` answers at once. A thread runs the
   job's passes, one pass at a time in the whole process (the GPU is spent serially), each recorded
   in `fill.json` (compare-and-swap) as it is submitted, under a lease on the job. A container that
   replaces this one re-attaches to a pass in flight rather than paying for it twice
   (`resume_orphans` at boot, `view` when a read finds the job orphaned). A pass that fails, is lost
   twice or outlives PART_TIMEOUT_SECONDS is `failed`: that part keeps its CPU fill.

Where it runs is the Rigger's own pick (`RUN_ON`, `target_of`), RunPod serverless unless the author
picks otherwise — never the project's ⚙ Run generation on, which is the Atlas Maker's: serverless (the
job body carries the graph and its images), an R&D pod that is running (its ComfyUI over HTTP, found
through RunPod's API and sent no Cloudflare token), the author's own ComfyUI through the tunnel, or
OpenAI's GPT Image (`OpenAI`: the same pass, its picture fitted to one of GPT Image's sizes and its
mask made transparent where it may draw, the key atlas-tool's env only). An HTTP target's installed
model files are looked up first (a pod's ComfyUI-Manager installs the edit model in a subfolder), and
OpenAI's key and model are, so a missing node, model or key fails the job before anything is spent; a
target without SAM (SAM_FILES; OpenAI runs none) runs the torso's pass unchecked.

    <client>/<project>/rig-from-frame/<job>/fill/<fill>/
        fill.json         where it runs, each part's pass, its state and the print of the canvas it
                          was made on (`canvas_print`), the cut's ETag, the REDRAW_VERSION (`redraw`)
        <part>.cpu.png    the part's canvas as the CPU filled it (the "before")
        <part>.mask.png   its made pixels on that canvas (white): what is redrawn
        <part>.in.png     what the model is shown: the part alone, what it covers HOLE (the torso and
                          the head: as the frame shows it), scaled (High detail: its first crop;
                          <part>.in<k>.png the rest)
        <part>.seen.png   the torso and the head: the part as the frame shows it, at the canvas's
                          size, which a pass's picture is checked against (`kept_of`)
        <part>.out<k>.png High detail: pass k's picture, kept until the last is stitched
        <part>.gpu.png    the canvas with the redraw in its made pixels and blended into the own
                          pixels round them (a patch fill: its made pixels) (the "after"), once done
    <client>/<project>/_jobs/rigfill/<fill>.json   `{job}` while the job runs: what the boot sweep reads

Authoring scratch, like the cut: never baked. A redraw ships only through the parts job's sheet.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import math
import os
import re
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
import rig_frame_fill_patch as patch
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
# What the model is shown where a part is hidden: one flat colour its instruction names, never the CPU
# fill (Qwen-Image-Edit copies its reference inside the mask: shown the CPU fill at 0.65 it moved the
# made pixels 1.9–5.7 / 255 off it, the smear kept). The latent starts from the CPU fill (its colours)
# noised DENOISE of the way: at 0.9 and 1.0 the model kept the HOLE colour (pink lenses where the
# glasses were, a pink neck); at 0.75 it painted the parts there (eyes, a beard, hoodie folds), no
# HOLE left (the owner's frame on an R&D pod, 2026-12-02).
HOLE = (255, 0, 255)
HOLE_NAME = "magenta"
DENOISE = 0.75
# The head's hidden areas are noised more in their core (ComfyUI core's Differential Diffusion: the
# noise mask is the strength map, DENOISE at the grown area's edge rising to CORE_DENOISE CORE_DEPTH
# canvas px in): a face is drawn there, not continued. At 0.75 throughout the model kept the CPU
# fill's shapes: the eyes behind the glasses came back as one eye and smooth skin, the lips under a
# hand as a cheek; with the core at 0.95 both eyes, the brows and the lips were drawn on five seeds
# of five.
# Every other part keeps 0.75 throughout: the torso's core at 0.95 grew a forearm and a hand where
# the arm had been (the owner's frame on an R&D pod, 2026-12-02). The head now removes what covers it
# (REMOVES); a head job queued before that still runs as it was made, with this core.
CORE_DENOISE, CORE_DEPTH = 0.95, 12
# …but a cast of HOLE stays where a hidden area is thin or deep under a joint (the owner's shin_r: a
# fifth of its made pixels pink). It is taken out after the pass (`decast`): the redraw's magenta,
# (R+B)/2 − G, above the CPU fill's, both blurred CAST_SIGMA px over the made pixels, is moved into
# green at the same luminance past CAST_MIN, so what the model drew stays (shin_r 20 % pink → 0.3 %,
# its fine detail unchanged).
CAST_SIGMA, CAST_MIN = 1.5, 4.0
# The torso is not shown a hole: it is shown what covers it as the frame shows it (the arms folded
# over it: `rig_frame_parts`' `seen`), told to remove that, and redrawn there from pure noise
# (REMOVE_DENOISE). Shown a hole the shape of an arm, every graph drew the arm back as a hoodie
# sleeve folded across the body, or a bare forearm and hand: at 0.75, 0.85 and 0.95; with the hole
# shown as its convex hull; started from a blur, from the Patch fill; with the background round the
# part filled so no outline of a body showed; cut into four crops (one drew a woman's face); with an
# instruction or a negative prompt naming no arm. Told to remove the arm it sees, the model drew the
# hoodie's front: its print, folds and the chain going on, no arm, sleeve or hand, on three seeds of
# three (the owner's NellyRigtest frame 10 on an R&D pod, 2026-12-02). At 0.9 the arm it was shown
# stayed.
# The head too: shown a hole the shape of the hand at its chin, it drew a finger back on the cheek,
# and the hand's outline and shadow left round the hole as the head's own (6 px darker than the
# cheek on the owner's frame 10) were traced as a line round it (the owner's NellyRigtest head after
# #2045, 2026-12-03). It is told what covers it by name (`covers`: the hand, the glasses, …).
REMOVES = ("torso", "head")
REMOVE_DENOISE = 1.0
# …and a remove pass may draw back what it is told to remove: the owner's NellyRigtest torso (frames
# 80 and 77, High detail, serverless, 2026-12-04) came back from two passes of three with the arm
# across the chest and the hand at the collar as it was shown them. What a pass kept (`kept_of`: the
# correlation of its picture's luminance with what it was shown, over the made pixels) was 0.51 and
# 0.63 there, against 0.28 for the pass that removed them and 0.05–0.29 for four heads that took the
# glasses and the hand off. Or it removes it and paints the white the part is shown on there, the
# figure ending where the part goes on: shown the torso with its knee to remove too (2026-12-07), the
# pass took the arm, hand and knee off and painted 86 % of what it makes white (`leaked`, so the CPU
# fill), against 0.1–5 % on the passes above and 25 % white on the one that removed the arm. Past
# KEPT_MAX, or with more than ENDED_MAX of what it makes left as the canvas (`ended_of`), the part's
# passes are made again from another seed, up to REMOVE_TRIES times in all, and the one that removed
# what covers it and left the least as the canvas is taken (what it left is the CPU fill, never
# worse than no redraw); a part each of whose passes drew it back fails, keeping its CPU fill.
# `kept_of` sees what covers the part drawn back as it was shown, not one drawn afresh in its place:
# on frame 80 two passes drew a new sleeve where the arm was (0.20 and 0.28).
KEPT_MAX = 0.4
ENDED_MAX = 0.4
REMOVE_TRIES = 3
RESEED = 104729
# So the torso's pass also looks at its own picture (ARM_CHECKED): SAM 3.1 (ComfyUI core's
# `SAM3_Detect`; Meta's SAM License, commercial use allowed) is asked for ARM_WORDS in the decoded
# picture, in the same graph, and what it finds comes back as that picture's alpha
# (`JoinImageWithAlpha`: 0 where found, `found_of`). A pass with more than ARM_MAX of its made pixels
# both painted by it and found drew what covers the part back (`armed_of`), and is made again like one
# `kept_of` catches. On 15 passes judged by eye (frame 80, an R&D pod, 2026-12-07) an arm kept, copied
# or drawn new read 0.21–0.64 and every clean front 0.000, where `kept_of` had taken the forearm kept
# folded across the belly (0.15) and a new sleeve (0.20); the CPU fill a pass leaves, which SAM reads
# as an arm, is not counted. The same graph on a pod read 0.642 for the arm copied and 0.000 for a
# clean front. A target without SAM runs the pass unchecked.
ARM_CHECKED = ("torso",)
ARM_WORDS = ("arm", "sleeve")
ARM_MAX = 0.05
SAM_NODE = "SAM3_Detect"
SAM_FILES = {("CheckpointLoaderSimple", "ckpt_name"): "sam3.1_multiplex_fp16.safetensors"}
SAM_THRESHOLD = 0.3

# A part making fewer pixels than this keeps the CPU fill: a seam that thin is what Telea paints well.
MIN_MADE = 200
LONG_SIDE = 1024
GROW = 4
MAX_PARTS = 24
# 🎨's quality: "standard" is one pass per part, the part whole at LONG_SIDE; "detail" (High detail)
# a pass per crop round each hidden area, at the part's own resolution or more (`plan_crops`).
# "patch" (Patch fill) is no GPU pass at all: the made pixels filled on the CPU with patches of the
# part's own pixels (`rig_frame_fill_patch`), in this process's job thread, each part stopped at
# PATCH_TIMEOUT_SECONDS; a part that fails keeps its CPU fill.
QUALITIES = ("standard", "detail", "patch")
# What a redraw or a patch fill paints on a given canvas, as a number each one records (`redraw` in
# its fill.json): raise it with any change to that (the graph, its prompts, denoise or masks, the
# stitch, `decast`, the patch fill), so the page marks every one made before as out of date rather
# than showing it as the current redraw (the owner read the glasses and the folded sleeve of redraws
# made before #2045 / #2046 as today's, 2026-12-03). A fill with no `redraw` is older than 1; 2 is
# the head removing what covers it and every redraw blended into the frame's own pixels; 3 is a
# part's soft outline (`rim`) never redrawn and the white it is shown on never painted in (`leaked`);
# 4 is the torso told by name what covers it, legs too, and a remove pass that draws it back or
# paints the background in its place made again (`kept_of`, `ended_of`); 5 is the torso's pass made
# again when SAM finds an arm or a sleeve it painted (`armed_of`).
REDRAW_VERSION = 5
PATCH_TIMEOUT_SECONDS = float(os.environ.get("RIG_FILL_PATCH_TIMEOUT") or 60)
# What a pass takes on the GPU, for the page to quote: SECONDS_PER_PASS for a STANDARD_PASS-sized
# picture, in proportion to its tokens — its picture's, 16 px each, and the edit node's 1 MP
# reference's, the same for every pass (`pass_seconds`). Fitted to the High detail real run (RTX PRO
# 4500): 4 Standard passes 45.9–55.7 s, 4 High detail ones 61.6–75.9 s, each within 9 % of it.
SECONDS_PER_PASS = 47
STANDARD_PASS = (496, 1024)
REF_TOKENS = 1024 * 1024 // 256
# A High detail crop's model picture: about DETAIL_AREA (what the edit node references a picture
# at), within Qwen-Image's own sizes (1328², 1664×928, … : MAX_AREA, MAX_SIDE), at most MAX_UP times
# the part's own pixels (the real run: a head at ×4 came back with 3.3× Standard's fine detail, a hand
# at ×6 with less than Standard's — shown a 6× upscale, the model kept it soft); a hidden area longer
# than TILE is tiled.
DETAIL_AREA = 1024 * 1024
MAX_AREA = 1_600_000
MAX_SIDE = 1664
MAX_UP = 4
TILE = 1024
PAD_MIN, PAD_SHARE = 32, 0.35
CROP_FEATHER = 12
MAX_PASSES = 6
# The made pixels' detail matching: HF is what a HF_SIGMA blur takes off; the part's own pixels it is
# matched to are those within RING px of them.
HF_SIGMA = 1.0
RING = 24
# Grain is the noise floor: the GRAIN_PERCENTILE of HF's local RMS over GRAIN_WINDOW px; less than
# GRAIN_MIN missing is none.
GRAIN_WINDOW, GRAIN_PERCENTILE, GRAIN_MIN = 5, 20, 0.3
SHARPEN_MAX = 1.0
# …and only where they have less than this share of their surroundings' (the rest is the art's own).
SHARPEN_BELOW = 0.85
# The redraw is blended into the frame's own pixels round what it makes (`blended`), never pasted onto
# the made pixels alone: pasted, its edge was a hard line and a step in colour and light against the
# kept pixels, and its glasses outline traced (the owner's NellyRigtest head, 2026-12-03). A pass's
# noise mask reaches `reach_of` px into them (GROW; REMOVE_REACH for a pass that removes what covers
# the part); the RIM px nearest the made pixels are taken whole (the occluder's outline and shadow
# left there: 5-6 px of the cheek darker than the rest next to the hand on frame 10), the rest
# feathered to the frame's own. No light is matched: on five real passes over the owner's head, past
# 2 px into the band the model's pixels were the frame's within a level (median), so the break was
# the paste and the outline, never a shift; matching the light to that band (a pull-push membrane)
# carried the outline's darkness into the hole as smears round the eyes.
REMOVE_REACH = P.REDRAW_REACH
RIM = 6
# A part is shown on white (`on_white`), and where a hidden area meets its outline the model may paint
# that white in as background: on the owner's NellyRigtest head (frame 80, High detail, 2026-12-04)
# 1026 made and 842 blended pixels came back with every channel 250 or more — white blobs where the
# sunglasses' arm and lens had been, a white edge down the jaw — against 21 such pixels (an earring)
# in the frame's own. Pixels the redraw paints that white from outside the part (`leaked`) keep the
# canvas's: the CPU fill, or the frame's own.
SURROUND_MIN = 240
PART_TIMEOUT_SECONDS = float(os.environ.get("RIG_FILL_PART_TIMEOUT") or 1800)
POLL_FIRST, POLL_MAX = 3.0, 15.0
# A target that does not know a pass just submitted may not have filed it yet.
LOST_GRACE_SECONDS = 60.0
# …and one that stops knowing a pass may be having an incident (RunPod 404s a job still rendering): a
# pass is lost only once the target has not known it this long, and is cancelled before it is resent.
LOST_RECHECK_SECONDS = 150.0
# A job nobody has run for this long (from its last submission) is closed, not resumed.
RESUME_WINDOW_HOURS = 12.0
ATTEMPTS = 2
# A target that does not answer when its models are looked up is asked this many times, backing off.
MODEL_TRIES = 4
# A job another container holds at boot (a rolling deploy overlaps the two) is looked at again once its
# lease can have expired, this many times.
DEFER_RECHECK_SECONDS = lease.LEASE_TTL_MS / 1000.0 + 15
DEFER_RECHECKS = 40

KEEP = (" Keep everything else exactly as it is: the same character, outline, style, colours, "
        "lighting and line work. Do not draw anything in the white background.")
# Each kind of part as its instruction names it: what it is, how it ends, what it is made of and what
# was in front of it (never to be drawn back into it).
PARTS_SAID = {
    "torso": ("shirt and body", " behind where the arms and hands were", "fabric, folds, print",
              "arms, hands or fingers"),
    "neck": ("neck", "", "skin, collar or jewellery", "a chin, a hand or fingers"),
    "upper_arm": ("upper arm", ", ending in a rounded elbow", "skin or sleeve, muscles, tattoos",
                  "a forearm, a hand or fingers"),
    "lower_arm": ("forearm", ", up to the wrist", "skin or sleeve, jewellery", "a hand or fingers"),
    "hand": ("hand", "", "skin, fingers, rings", ""),
    "pelvis": ("hips", "", "trousers or skirt, belt, folds", "legs, arms, hands or fingers"),
    "thigh": ("thigh", ", ending in a rounded knee", "trousers or skin, folds",
              "a shin, a foot, an arm, a hand or fingers"),
    "shin": ("lower leg", ", down to the ankle", "trousers or skin, folds",
             "a foot, an arm, a hand or fingers"),
    "foot": ("foot", "", "shoe or skin, laces", ""),
}
OTHER_SAID = ("part of the character", "", "material", "anything that was in front of it")
# The head is told it is a face with nothing worn on it or in front of it, and which of its features
# the hidden areas hold (`rig_frame_parts.face_hidden`): told only "head … skin, eyes, hair" and "do not
# draw glasses", the model drew eyes inside the lenses' outline, completed the rims left round them
# as glasses frames and painted the mouth under a hand as a cheek with no lips (the owner's NellyRigtest
# frame 10, 2026-12-02).
FACE_SAID = {"eyes": "both eyes, open", "brows": "the eyebrows", "nose": "the nose",
             "mouth": "the whole mouth with both lips", "chin": "the chin"}
NO_EYEWEAR = (" The face wears no glasses, sunglasses or other eyewear and nothing is in front of it: "
              "draw no frames, lenses, hand or fingers.")
# What covers a part, as a remove instruction names it (`rig_frame_parts.covered_by`): by its kind, a
# prop by its name without `prop_` and its side.
COVERS_SAID = {"hand": "hand and fingers", "lower_arm": "forearm", "upper_arm": "arm",
               "thigh": "leg", "shin": "leg", "foot": "foot", "pelvis": "hips",
               "glasses": "glasses", "earring": "earring", "chain": "chain",
               "wrist": "watch or bracelet", "ring": "ring"}
DETAIL_ASK = (" Match the sharpness, fine texture and line detail of the surrounding painted areas: "
              "no blur, no smoothing.")

FILL_ID = P.FILL_ID
LEASE_TOOL = "rigFill"
INSTANCE_ID = ((os.environ.get("RAILWAY_REPLICA_ID") or os.environ.get("RAILWAY_DEPLOYMENT_ID")
                or uuid.uuid4().hex)[:24])
SETTLED = ("done", "failed")

# One pass at a time in this process: the GPU is spent serially, and a warm worker reused.
_GPU = threading.Semaphore(1)
# …and one patch fill at a time: each is a CPU-bound child process beside this service's requests.
_CPU = threading.Semaphore(1)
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


class Missing(RuntimeError):
    """The target lacks the edit node or a model file: no pass can run there, asking again or not."""


# --- what the model is shown ---------------------------------------------------------------------


def kind_of(part: str) -> str:
    return part[:-2] if part[-2:] in ("_l", "_r") else part


def removes(part: str) -> bool:
    """Whether a part's pass is shown what covers it and told to remove that (REMOVES), not a hole."""
    return kind_of(part) in REMOVES


def said_covers(covers: list[str] | tuple) -> str:
    """What covers a part, named (COVERS_SAID): "the glasses and the hand and fingers"; "" for
    nothing."""
    words: list[str] = []
    for o in covers:
        k = kind_of(o[len("prop_"):] if o.startswith("prop_") else o)
        w = COVERS_SAID.get(k, k.replace("_", " "))
        if w not in words:
            words.append(w)
    said = ["the " + w for w in words]
    return ", ".join(said[:-1]) + " and " + said[-1] if len(said) > 1 else "".join(said)


def prompt_for(part: str, quality: str = "standard", hides: list[str] | tuple = (),
               remove: bool | None = None, covers: list[str] | tuple = ()) -> str:
    """The pass's instruction: paint the HOLE colour (where the part is hidden) as the part going on,
    never what was in front of it; keep the rest. The head's names the face's features `hides`. With
    `remove` (default: whether the part `removes` what covers it; a job keeps what it was made with)
    it is told to remove what covers it, named (`covers`; the kinds it may be when none is), and show
    the part behind."""
    remove = removes(part) if remove is None else remove
    if remove and kind_of(part) == "head":
        said = [FACE_SAID[f] for f in FACE_SAID if f in hides]
        front = said_covers(covers)
        ask = (f"Remove {front or 'everything'} in front of this face and show the face and head behind "
               "them" + (": " + ", ".join(said) if said else "") + ", with the same skin, hair, colours, "
               "lighting and shading as round them."
               + (" The face wears no glasses or other eyewear." if "glasses" in front else ""))
    elif remove:
        noun, _end, stuff, front = PARTS_SAID.get(kind_of(part), OTHER_SAID)
        ask = (f"Remove {said_covers(covers) or 'the ' + front} in front of this {noun}, with any "
               f"sleeves, watches or bracelets on them, and show the {noun} behind them: the same "
               f"{stuff}, colours, lighting and shading as round it.")
    elif kind_of(part) == "head":
        said = [FACE_SAID[f] for f in FACE_SAID if f in hides]
        ask = (f"The flat {HOLE_NAME} areas are where this head and face are hidden. Paint all of them "
               "as the face and head continuing there" + (": " + ", ".join(said) if said else "")
               + f", with the same skin, hair, colours, lighting and shading as round them, so no "
               f"{HOLE_NAME} is left." + NO_EYEWEAR)
    else:
        noun, end, stuff, front = PARTS_SAID.get(kind_of(part), OTHER_SAID)
        ask = (f"The flat {HOLE_NAME} area is where this {noun} is hidden. Paint all of it as the {noun} "
               f"continuing there{end}: the same {stuff}, colours, lighting and shading as round it, so "
               f"no {HOLE_NAME} is left." + (f" Do not draw {front}." if front else ""))
    return ask + KEEP + (DETAIL_ASK if quality == "detail" else "")


def scaled_size(w: int, h: int) -> tuple[int, int]:
    """The canvas scaled so its long side is LONG_SIDE, each side a multiple of 16 (the latent's)."""
    k = LONG_SIDE / max(w, h)
    return max(16, int(round(w * k / 16)) * 16), max(16, int(round(h * k / 16)) * 16)


def on_white(img: np.ndarray, made: np.ndarray) -> np.ndarray:
    """The part alone on white at its own size, what it covers as the CPU filled it (opaque, so its
    half-covered rim does not fade into the white): float RGB."""
    a = img[..., 3:4].astype(np.float32) / 255.0
    rgb = img[..., :3].astype(np.float32) * a + 255.0 * (1 - a)
    rgb[made] = img[..., :3][made]
    return rgb


def _resized(a: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """`a` at `size` (w, h): cubic up, area down (what keeps a down-scaled picture sharp)."""
    up = size[0] * size[1] >= a.shape[0] * a.shape[1]
    return cv2.resize(a, size, interpolation=cv2.INTER_CUBIC if up else cv2.INTER_AREA)


def start_input(img: np.ndarray, made: np.ndarray) -> np.ndarray:
    """What a Standard pass's latent starts from: `on_white` at `scaled_size` (RGB)."""
    size = scaled_size(img.shape[1], img.shape[0])
    rgb = cv2.resize(on_white(img, made), size, interpolation=cv2.INTER_CUBIC)
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


def holed(rgb: np.ndarray, made: np.ndarray) -> np.ndarray:
    """`rgb` with the made pixels (`made` at any size, taken nearest) one flat HOLE colour."""
    at = cv2.resize(made.astype(np.uint8), (rgb.shape[1], rgb.shape[0]),
                    interpolation=cv2.INTER_NEAREST).astype(bool)
    out = rgb.copy()
    out[at] = HOLE
    return out


def model_input(img: np.ndarray, made: np.ndarray) -> np.ndarray:
    """What a Standard pass is shown: `start_input` with what the part covers HOLE (RGB)."""
    return holed(start_input(img, made), made)


def _grown(made: np.ndarray, grow: int = GROW) -> np.ndarray:
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1,) * 2)
    return cv2.dilate(made.astype(np.uint8), k) * 255


def reach_of(remove: bool) -> int:
    """How far into the part's own pixels a pass redraws: GROW, or REMOVE_REACH for one that removes
    what covers the part (the occluder's outline and shadow round the hole are redrawn too)."""
    return REMOVE_REACH if remove else GROW


def core_of(part: str) -> float:
    """How far the core of a part's hidden areas is noised: CORE_DENOISE for the head, DENOISE (as
    their edge) for every other part."""
    return CORE_DENOISE if kind_of(part) == "head" else DENOISE


def strength(made: np.ndarray, core: float = DENOISE, grow: int = GROW) -> np.ndarray:
    """The noise mask at the canvas's size: the made pixels grown `grow` px (the redraw blends into
    the part's own, `blended`). With a `core` past DENOISE it is Differential Diffusion's strength map
    (255 = `core`): DENOISE at the grown area's edge rising to `core` CORE_DEPTH px in, 0 elsewhere."""
    if core <= DENOISE:
        return _grown(made, grow)
    grown = _grown(made, grow) > 0
    depth = cv2.distanceTransform(grown.astype(np.uint8), cv2.DIST_L2, 5)
    edge = DENOISE / core
    v = np.where(grown, edge + (1 - edge) * np.clip(depth / CORE_DEPTH, 0.0, 1.0), 0.0)
    return np.clip(np.rint(v * 255), 0, 255).astype(np.uint8)


def _sized(mask: np.ndarray, size, core: float) -> np.ndarray:
    """A noise mask at the model's `size`: a strength map resized smoothly, a plain mask nearest."""
    smooth = core > DENOISE
    return cv2.resize(mask, tuple(size), interpolation=cv2.INTER_LINEAR if smooth else cv2.INTER_NEAREST)


def model_mask(made: np.ndarray, core: float = DENOISE, grow: int = GROW) -> np.ndarray:
    """The made pixels' `strength`, at `scaled_size`."""
    return _sized(strength(made, core, grow), scaled_size(made.shape[1], made.shape[0]), core)


# --- High detail: crop and stitch ------------------------------------------------------------------
#
# Why a Standard redraw reads soft beside the part's own pixels (measured on real parts with a hidden
# band of known truth): the CPU fill it is seeded with holds ~0.2 of the art's fine detail, and the edit
# model keeps what its reference picture shows in the hole (a grey hole came back grey from pure noise);
# the part is shown whole at LONG_SIDE, a fractional ×1.4 for the torso; and the made pixels alone take
# the resample round trip, the own pixels staying native. Parts are template-sized (80–750 px), so a
# Standard pass scales them up, not down: with a perfect model its round trip keeps ~0.89 of the detail.
#
# High detail edits a padded crop round each hidden area instead, shown more of the part round it,
# scaled up a whole number of times (×2–4) to about the model's 1 MP and never below the part's own
# resolution (a hidden area longer than TILE is tiled), and stitches each crop into its own area at the
# part's own size; then the made pixels' sharpness and grain are matched to the part's own pixels round
# them, and the redraw is `blended` into those, so it does not read as a soft patch.


def scale_for(bw: int, bh: int) -> int:
    """The whole number of times a `bw`×`bh` crop is scaled up: the most that keeps it within
    Qwen-Image's own sizes (MAX_AREA, MAX_SIDE), at most MAX_UP, at least 1 (never below the part's
    own resolution). Whole, because the round trip at a whole factor keeps more of the finest detail:
    0.71–0.77 of it at 2–4 against 0.60–0.68 at 1.3–2.4, and all of it at 1."""
    k = MAX_UP
    while k > 1 and (bw * bh * k * k > MAX_AREA or max(bw, bh) * k > MAX_SIDE):
        k -= 1
    return k


def _span(a: int, b: int, want: int, n: int) -> tuple[int, int]:
    """[a, b) grown about its middle to `want` long, kept on a side `n` long where it fits."""
    if want <= b - a:
        return a, b
    want = min(want, n)
    a = max(0, min(n - want, (a + b - want) // 2))
    return a, a + want


def sized(take: tuple[int, int, int, int], w: int, h: int) -> dict:
    """A crop as a pass takes it. `take`: the canvas pixels it is stitched into. `box`: what the model
    is shown, `take` with more of the part round it until the model's picture is about DETAIL_AREA
    (the edit node references its picture at 1 MP: a crop that size is referenced at its own scale),
    its sides then grown (past the canvas, on white, where they must) to a multiple of 16 at the
    crop's `scale_for`. `size`: the model's picture."""
    tx0, ty0, tx1, ty1 = take
    bw, bh = tx1 - tx0, ty1 - ty0
    k = scale_for(bw, bh)
    room, cap = DETAIL_AREA / (k * k), MAX_SIDE // k
    gw, gh = bw, bh
    if bw * bh < room:
        grow = (room / (bw * bh)) ** 0.5
        gw, gh = max(bw, min(w, cap, int(bw * grow))), max(bh, min(h, cap, int(bh * grow)))
        # One side stopped by the canvas: the other takes the rest of the room.
        if gw < bw * grow - 1:
            gh = max(gh, min(h, cap, int(room / gw)))
        elif gh < bh * grow - 1:
            gw = max(gw, min(w, cap, int(room / gh)))
    (x0, x1), (y0, y1) = _span(tx0, tx1, gw, w), _span(ty0, ty1, gh, h)
    unit = 16 // math.gcd(k, 16)

    def whole(a: int, b: int) -> tuple[int, int]:
        extra = -(b - a) % unit
        return a - extra // 2, b + extra - extra // 2

    (x0, x1), (y0, y1) = whole(x0, x1), whole(y0, y1)
    return {"take": list(take), "box": [x0, y0, x1, y1], "size": [(x1 - x0) * k, (y1 - y0) * k]}


def fitted(take: tuple[int, int, int, int]) -> dict:
    """The fallback crop of all a part hides, fitted to DETAIL_AREA (down where it is larger)."""
    x0, y0, x1, y1 = take
    k = min(MAX_UP, (DETAIL_AREA / ((x1 - x0) * (y1 - y0))) ** 0.5)
    return {"take": list(take), "box": list(take),
            "size": [max(16, int(np.ceil((x1 - x0) * k / 16)) * 16),
                     max(16, int(np.ceil((y1 - y0) * k / 16)) * 16)]}


def _padded(box: tuple[int, int, int, int], w: int, h: int) -> tuple[int, int, int, int]:
    x0, y0, x1, y1 = box
    pad = max(PAD_MIN, int(round(PAD_SHARE * max(x1 - x0, y1 - y0))))
    return max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)


def _union(a, b):
    return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])


def _meets(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def _area(b) -> int:
    return (b[2] - b[0]) * (b[3] - b[1])


def _merged(boxes: list) -> list:
    """`boxes` with every two that overlap made one, and then the cheapest pairs joined until at most
    MAX_PASSES are left."""
    boxes = list(boxes)
    while True:
        pair = next(((i, j) for i in range(len(boxes)) for j in range(i + 1, len(boxes))
                     if _meets(boxes[i], boxes[j])), None)
        if pair is None and len(boxes) <= MAX_PASSES:
            return boxes
        if pair is None:
            pair = min(((i, j) for i in range(len(boxes)) for j in range(i + 1, len(boxes))),
                       key=lambda p: _area(_union(boxes[p[0]], boxes[p[1]]))
                       - _area(boxes[p[0]]) - _area(boxes[p[1]]))
        i, j = pair
        boxes[i] = _union(boxes[i], boxes[j])
        del boxes[j]


def _tiles(box, made: np.ndarray) -> list:
    """`box` cut into tiles no side longer than TILE, overlapping by 2 × CROP_FEATHER (so the
    feathered weights add to one everywhere), the tiles with nothing made in them left out."""
    x0, y0, x1, y1 = box
    over = 2 * CROP_FEATHER

    def cuts(a: int, b: int) -> list[tuple[int, int]]:
        n = max(1, int(np.ceil((b - a - over) / (TILE - over))))
        if n == 1:
            return [(a, b)]
        step = (b - a - over) / n
        return [(a + int(round(i * step)), min(b, a + int(round(i * step)) + int(np.ceil(step)) + over))
                for i in range(n)]

    return [(tx0, ty0, tx1, ty1) for ty0, ty1 in cuts(y0, y1) for tx0, tx1 in cuts(x0, x1)
            if made[ty0:ty1, tx0:tx1].any()]


def plan_crops(made: np.ndarray) -> list[dict]:
    """High detail's passes for one part (`sized`): a padded crop round each hidden area (areas
    nearer than PAD_MIN one crop; a crop longer than TILE tiled), each at least the part's own
    resolution. A part that would take more than MAX_PASSES is one crop of all it hides, fitted to
    DETAIL_AREA."""
    h, w = made.shape
    near = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (PAD_MIN + 1,) * 2)
    n, labels = cv2.connectedComponents(cv2.dilate(made.astype(np.uint8), near), connectivity=8)
    boxes = []
    for i in range(1, n):
        ys, xs = np.nonzero((labels == i) & made)
        if len(xs):
            boxes.append(_padded((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1), w, h))
    tiles = [t for b in _merged(boxes) for t in _tiles(b, made)]
    if len(tiles) > MAX_PASSES:
        ys, xs = np.nonzero(made)
        return [fitted(_padded((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1), w, h))]
    return [sized(t, w, h) for t in tiles]


def _cut(a: np.ndarray, box: list[int], fill: float) -> np.ndarray:
    """`a` cut to `box`, what lies past its edges `fill`."""
    x0, y0, x1, y1 = box
    h, w = a.shape[:2]
    out = np.full((y1 - y0, x1 - x0, *a.shape[2:]), fill, a.dtype)
    sx0, sy0, sx1, sy1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
    out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out


def crop_start(img: np.ndarray, made: np.ndarray, crop: dict) -> np.ndarray:
    """What a High detail pass's latent starts from: `on_white` cut to the crop, at its model size
    (RGB): Lanczos up (a shade sharper than cubic), area down for the fallback."""
    part = _cut(on_white(img, made), crop["box"], 255.0)
    size = tuple(crop["size"])
    up = size[0] >= part.shape[1]
    rgb = cv2.resize(part, size, interpolation=cv2.INTER_LANCZOS4 if up else cv2.INTER_AREA)
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


def crop_input(img: np.ndarray, made: np.ndarray, crop: dict) -> np.ndarray:
    """What a High detail pass is shown: `crop_start` with what the part covers HOLE (RGB)."""
    return holed(crop_start(img, made, crop), _cut(made, crop["box"], False))


def crop_mask(made: np.ndarray, crop: dict, core: float = DENOISE, grow: int = GROW) -> np.ndarray:
    """The made pixels' `strength`, cut to the crop, at its model size."""
    return _sized(_cut(strength(made, core, grow), crop["box"], 0), crop["size"], core)


def pass_input(img: np.ndarray, made: np.ndarray, crop: dict | None,
               seen: np.ndarray | None = None) -> np.ndarray:
    """What a pass is shown (a Standard pass with no `crop`): the part with what it covers HOLE; or,
    given `seen` (a part that `removes` what covers it), the part as the frame shows it there, which
    its latent also starts from."""
    if seen is not None:
        return crop_start(seen, made, crop) if crop else start_input(seen, made)
    return crop_input(img, made, crop) if crop else model_input(img, made)


def _ramp(a: int, b: int, n: int) -> np.ndarray:
    """Across [a, b) of a side n long, on the canvas: 1 inside, falling over CROP_FEATHER to an edge
    that is not the canvas's (a crop's own edge blends into the next crop; the canvas's does not)."""
    i = np.arange(max(0, a), min(n, b), dtype=np.float32) + 0.5
    far = np.full_like(i, np.inf)
    d = np.minimum(i - a if a > 0 else far, b - i if b < n else far)
    return np.clip(d / CROP_FEATHER, 0.0, 1.0).astype(np.float32)


def crop_weight(crop: dict, h: int, w: int) -> tuple[tuple[slice, slice], np.ndarray]:
    """Where on an h×w canvas a crop is stitched (its `take`: never the context round it, so two
    crops' drawings are not averaged into a blur) and how much of it is taken there (`_ramp`)."""
    x0, y0, x1, y1 = crop["take"]
    at = (slice(max(0, y0), min(h, y1)), slice(max(0, x0), min(w, x1)))
    return at, np.minimum(_ramp(y0, y1, h)[:, None], _ramp(x0, x1, w)[None, :])


def picture(blob: bytes) -> np.ndarray:
    """A pass's answer as RGB."""
    return np.array(Image.open(io.BytesIO(blob)).convert("RGB"))


def stitched(img: np.ndarray, crops: list[dict], pictures: list[np.ndarray]) -> np.ndarray:
    """The crops' pictures (RGB) back at the part's own size, each where it was cut from, tiles that
    overlap feathered into each other: float RGB at the canvas's size (the CPU fill where no crop
    is)."""
    h, w = img.shape[:2]
    acc = np.zeros((h, w, 3), np.float32)
    wsum = np.zeros((h, w), np.float32)
    for crop, pic in zip(crops, pictures):
        x0, y0, x1, y1 = crop["box"]
        out = _resized(pic.astype(np.float32), (x1 - x0, y1 - y0))
        at, wt = crop_weight(crop, h, w)
        out = out[at[0].start - y0:at[0].stop - y0, at[1].start - x0:at[1].stop - x0]
        acc[at] += out * wt[..., None]
        wsum[at] += wt
    rgb = img[..., :3].astype(np.float32).copy()
    hit = wsum > 0
    rgb[hit] = acc[hit] / wsum[hit][:, None]
    return rgb


def pass_seconds(size) -> float:
    """About what a pass on a `size` picture takes on the GPU (see SECONDS_PER_PASS)."""
    def tokens(w: int, h: int) -> int:
        return (w // 16) * (h // 16) + REF_TOKENS

    return SECONDS_PER_PASS * tokens(*size) / tokens(*STANDARD_PASS)


def _blur(a: np.ndarray, opacity: np.ndarray) -> np.ndarray:
    """`a` blurred HF_SIGMA over its opaque pixels only: what lies past the silhouette (whatever
    RGB a transparent pixel holds) never bleeds into it."""
    o = opacity.astype(np.float32)
    num = cv2.GaussianBlur(a * (o[..., None] if a.ndim == 3 else o), (0, 0), HF_SIGMA)
    den = np.maximum(cv2.GaussianBlur(o, (0, 0), HF_SIGMA), 1e-3)
    return num / (den[..., None] if a.ndim == 3 else den)


def _lum(rgb: np.ndarray) -> np.ndarray:
    return rgb @ np.array([0.299, 0.587, 0.114], np.float32)


def _grain(hf: np.ndarray) -> np.ndarray:
    """The local RMS of `hf` over GRAIN_WINDOW px."""
    return np.sqrt(np.maximum(cv2.blur(hf * hf, (GRAIN_WINDOW, GRAIN_WINDOW)), 0.0))


def detail_of(rgb: np.ndarray, where: np.ndarray, opacity: np.ndarray | None = None) -> tuple[float, float]:
    """How much fine detail `rgb` has in `where`: the high-frequency energy (mean |HF|, line work and
    all) and the grain — the noise floor, the GRAIN_PERCENTILE of the local RMS of HF: what its
    flattest areas carry, which line work, hair and eyes do not move (cel-shaded art has about none).
    HF is what an HF_SIGMA blur over the `opacity` takes off."""
    lum = _lum(rgb)
    hf = lum - _blur(lum, np.ones(lum.shape, bool) if opacity is None else opacity)
    if int(where.sum()) < 16:
        return 0.0, 0.0
    return float(np.abs(hf[where]).mean()), float(np.percentile(_grain(hf)[where], GRAIN_PERCENTILE))


def matched(rgb: np.ndarray, img: np.ndarray, made: np.ndarray, seed: int) -> np.ndarray:
    """`rgb`'s made pixels given the sharpness and grain of the part's own pixels round them (within
    RING px): an unsharp mask up to SHARPEN_MAX where they are softer, then luminance grain where
    they are smoother. Measured and sharpened over the opaque pixels alone, away from the silhouette;
    flat art (no grain round it) gets none."""
    opaque = img[..., 3] == 255
    inner = np.ones((3, 3), np.uint8)
    deep = cv2.erode(opaque.astype(np.uint8), inner, iterations=3).astype(bool)
    core = cv2.erode(made.astype(np.uint8), inner, iterations=2).astype(bool) & deep
    ring = (cv2.dilate(made.astype(np.uint8), np.ones((2 * RING + 1,) * 2, np.uint8)).astype(bool)
            & cv2.erode((opaque & ~made).astype(np.uint8), inner, iterations=2).astype(bool) & deep)
    if core.sum() < 16 or ring.sum() < 16:
        return rgb
    want_hf, want_grain = detail_of(img[..., :3].astype(np.float32), ring, opaque)
    got_hf, _ = detail_of(rgb, core, opaque)
    out = rgb.copy()
    if 0 < got_hf < SHARPEN_BELOW * want_hf:
        k = min(SHARPEN_MAX, want_hf / got_hf - 1.0)
        out = out + k * (out - _blur(out, opaque))
    _, got_grain = detail_of(out, core, opaque)
    add = (max(0.0, want_grain ** 2 - got_grain ** 2)) ** 0.5
    if add > GRAIN_MIN:
        noise = np.random.default_rng(seed).normal(0.0, 1.0, made.shape).astype(np.float32)
        hf = noise - _blur(noise, np.ones(made.shape, bool))
        out = out + (add / float(np.median(_grain(hf)))) * hf[..., None]
    rgb = rgb.copy()
    rgb[made] = out[made]
    return rgb


def blend_weight(img: np.ndarray, made: np.ndarray, remove: bool) -> np.ndarray:
    """How much of the redraw each pixel takes: 1 on the made pixels and on the part's opaque own
    pixels within RIM px of them (a remove pass: the occluder's outline there is redrawn), falling to
    0 at `reach_of` px (the feather into the frame's own); 0 farther off, on a soft edge and off the
    part."""
    reach, rim = reach_of(remove), RIM if remove else 0
    d = cv2.distanceTransform((~made).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    band = ~made & (img[..., 3] == 255) & (d <= reach)
    ramp = np.clip((reach + 1 - d) / (reach + 1 - rim), 0.0, 1.0)
    return np.where(made, 1.0, np.where(band, ramp, 0.0)).astype(np.float32)


def leaked(img: np.ndarray, rgb: np.ndarray, take: np.ndarray) -> np.ndarray:
    """The pixels of `take` the redraw (`rgb`, float RGB) painted as the white its part is shown on
    (`on_white`), reaching in from outside the part — joined to its transparent pixels or the canvas's
    edge through such white and the soft outline not taken: the background drawn into the part, not
    the part."""
    white = take & (rgb.min(axis=2) >= SURROUND_MIN)
    if not white.any():
        return white
    outside = np.pad(img[..., 3] == 0, 1, constant_values=True)
    path = np.pad(white | (~take & (img[..., 3] < 255)), 1, constant_values=True) | outside
    _, lab = cv2.connectedComponents(path.astype(np.uint8), connectivity=8)
    out = np.zeros(int(lab.max()) + 1, bool)
    out[np.unique(lab[outside])] = True
    out[0] = False
    return white & out[lab[1:-1, 1:-1]]


def blended(img: np.ndarray, made: np.ndarray, rgb: np.ndarray, remove: bool) -> np.ndarray:
    """The canvas with the redraw (`rgb`, float RGB at its size) blended in (`blend_weight`): neither
    a hard edge nor the occluder's outline shows. The silhouette (alpha), the own pixels farther off
    and what the redraw `leaked` in from round the part stay the canvas's."""
    wt = blend_weight(img, made, remove)
    wt[leaked(img, rgb, wt > 0)] = 0.0
    wt = wt[..., None]
    mix = wt * rgb + (1 - wt) * img[..., :3].astype(np.float32)
    after = img.copy()
    take = wt[..., 0] > 0
    after[take, :3] = np.clip(np.rint(mix[take]), 0, 255).astype(np.uint8)
    return after


def _magenta(rgb: np.ndarray) -> np.ndarray:
    return (rgb[..., 0] + rgb[..., 2]) / 2 - rgb[..., 1]


def decast(rgb: np.ndarray, img: np.ndarray, made: np.ndarray) -> np.ndarray:
    """`rgb` (float RGB at the canvas's size) with what is left of HOLE taken out of the made pixels:
    its magenta above the CPU fill's (`img`), both blurred CAST_SIGMA px over the made pixels, past
    CAST_MIN, moved into green at the same luminance (R and B down 0.587, G up 0.413 a level)."""
    w = made.astype(np.float32)

    def low(a: np.ndarray) -> np.ndarray:
        return (cv2.GaussianBlur(a * w, (0, 0), CAST_SIGMA)
                / np.maximum(cv2.GaussianBlur(w, (0, 0), CAST_SIGMA), 1e-3))

    over = low(_magenta(rgb)) - low(_magenta(img[..., :3].astype(np.float32))) - CAST_MIN
    excess = np.where(made, np.maximum(over, 0.0), 0.0).astype(np.float32)
    out = rgb.astype(np.float32).copy()
    out[..., 0] -= 0.587 * excess
    out[..., 1] += 0.413 * excess
    out[..., 2] -= 0.587 * excess
    return out


def detail_after(img: np.ndarray, made: np.ndarray, crops: list[dict], pictures: list[np.ndarray],
                 seed: int, remove: bool = False) -> np.ndarray:
    """The canvas with a High detail redraw: the crops stitched, matched to the part's own detail,
    HOLE's cast taken out (a pass shown a hole), `blended` into the frame's own pixels round it."""
    rgb = matched(stitched(img, crops, pictures), img, made, seed)
    return blended(img, made, rgb if remove else decast(rgb, img, made), remove)


def checked(g: dict, sam: dict) -> dict:
    """`g` with its decoded picture checked for what covered the part (ARM_WORDS, SAM 3.1 as `sam`
    names its checkpoint): what SAM finds comes back as the saved picture's alpha, 0 where found."""
    g["sam"] = {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": sam["ckpt_name"]}}
    found: list | None = None
    for w in ARM_WORDS:
        g[f"sam_{w}_text"] = {"class_type": "CLIPTextEncode", "inputs": {"clip": ["sam", 1], "text": w}}
        g[f"sam_{w}"] = {"class_type": SAM_NODE, "inputs": {
            "model": ["sam", 0], "image": ["decode", 0], "conditioning": [f"sam_{w}_text", 0],
            "threshold": SAM_THRESHOLD, "refine_iterations": 2, "individual_masks": False}}
        if found is None:
            found = [f"sam_{w}", 0]
        else:
            g[f"sam_or_{w}"] = {"class_type": "MaskComposite", "inputs": {
                "destination": found, "source": [f"sam_{w}", 0], "x": 0, "y": 0, "operation": "or"}}
            found = [f"sam_or_{w}", 0]
    g["sam_join"] = {"class_type": "JoinImageWithAlpha", "inputs": {"image": ["decode", 0], "alpha": found}}
    g["save"]["inputs"]["images"] = ["sam_join", 0]
    return g


def found_of(blob: bytes) -> np.ndarray | None:
    """What SAM found in a checked pass's picture (`checked`: its alpha, 0 where found), at the
    picture's size; None for a picture that was not checked."""
    im = Image.open(io.BytesIO(blob))
    return np.array(im)[..., 3] < 128 if im.mode == "RGBA" else None


def found_at(img: np.ndarray, crops: list[dict] | None, founds: list) -> np.ndarray | None:
    """What SAM found, at the canvas's size: a Standard pass's, or a High detail pass's crops'
    stitched as their pictures are; None when a picture was not checked."""
    if not founds or any(f is None for f in founds):
        return None
    h, w = img.shape[:2]
    if not crops:
        return cv2.resize(founds[0].astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST) > 0
    pics = [np.repeat(f[..., None].astype(np.float32) * 255.0, 3, axis=2) for f in founds]
    return stitched(np.zeros((h, w, 4), np.uint8), crops, pics)[..., 0] > 127.5


def armed_of(img: np.ndarray, after: np.ndarray, made: np.ndarray, found: np.ndarray) -> float:
    """How much of what covers a part a pass drew, as SAM sees it: the share of the made pixels that
    the pass painted (`after` differs from the canvas `img` there) and SAM `found`. What it left as the
    CPU fill does not count."""
    n = int(made.sum())
    if not n:
        return 0.0
    drawn = made & (after[..., :3] != img[..., :3]).any(axis=2)
    return float((drawn & found).sum()) / n


def graph(image: str, start: str, mask: str, prompt: str, seed: int, models: dict, prefix: str,
          core: float = DENOISE, denoise: float = DENOISE, check: dict | None = None) -> dict:
    """One masked pass as a ComfyUI API prompt, ComfyUI core nodes only: Qwen-Image-Edit-2509 shown
    the part with what it covers HOLE (`image`) and told to paint the part there, the latent started
    from the CPU fill (`start`) with the mask as its noise mask, denoised `denoise` of the way; with
    a `core` past DENOISE, the mask is Differential Diffusion's strength map, `core` in a hidden
    area's core (`strength`). A part that `removes` what covers it is shown it and started from it
    (`image` and `start` the same), at REMOVE_DENOISE. The decode saved; given `check` (SAM's
    checkpoint as the target names it), with what SAM finds in it as its alpha (`checked`)."""
    g = {
        "load": {"class_type": "LoadImage", "inputs": {"image": image}},
        "start": {"class_type": "LoadImage", "inputs": {"image": start}},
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
        "enc": {"class_type": "VAEEncode", "inputs": {"pixels": ["start", 0], "vae": ["vae", 0]}},
        "noise_mask": {"class_type": "SetLatentNoiseMask",
                       "inputs": {"samples": ["enc", 0], "mask": ["mask", 0]}},
        "shift": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["unet", 0], "shift": SHIFT}},
        "norm": {"class_type": "CFGNorm", "inputs": {"model": ["shift", 0], "strength": 1.0}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["norm", 0], "positive": ["pos", 0], "negative": ["neg", 0],
            "latent_image": ["noise_mask", 0], "seed": int(seed), "steps": STEPS, "cfg": CFG,
            "sampler_name": "euler", "scheduler": "simple", "denoise": denoise}},
        "decode": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["decode", 0], "filename_prefix": prefix}},
    }
    if core > DENOISE:
        g["dd"] = {"class_type": "DifferentialDiffusion", "inputs": {"model": ["norm", 0]}}
        g["sample"]["inputs"].update(model=["dd", 0], denoise=core)
    return checked(g, check) if check else g


def after_of(img: np.ndarray, made: np.ndarray, result: bytes, remove: bool = False) -> np.ndarray:
    """The canvas with the model's picture `blended` in, HOLE's cast taken out first (a pass shown a
    hole; one that removes what covers the part was shown no HOLE)."""
    out = np.array(Image.open(io.BytesIO(result)).convert("RGB"))
    full = cv2.resize(out, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA).astype(np.float32)
    return blended(img, made, full if remove else decast(full, img, made), remove)


def kept_of(after: np.ndarray, seen: np.ndarray, made: np.ndarray) -> float:
    """How much of what covers a part a remove pass drew back: the correlation of the redrawn
    canvas's luminance (`after`) with the part as the frame shows it (`seen`, what the pass was shown)
    over the made pixels; 0 where either is flat."""
    if int(made.sum()) < 16:
        return 0.0
    a = _lum(after[..., :3].astype(np.float32))[made]
    b = _lum(seen[..., :3].astype(np.float32))[made]
    sa, sb = float(a.std()), float(b.std())
    if sa < 1e-3 or sb < 1e-3:
        return 0.0
    return float(((a - a.mean()) * (b - b.mean())).mean() / (sa * sb))


def ended_of(img: np.ndarray, after: np.ndarray, made: np.ndarray) -> float:
    """The share of a part's made pixels a pass left as the canvas (`img`) in the redrawn canvas
    (`after`): the white it painted in from round the part (`leaked`), the figure ended there."""
    n = int(made.sum())
    if not n:
        return 0.0
    return float((made & (after[..., :3] == img[..., :3]).all(axis=2)).sum()) / n


# --- where it runs ---------------------------------------------------------------------------------


# Where 🎨 runs, as the Rigger offers it. Serverless by default: it needs no pod started or stopped,
# and its workers mount the network volume the R&D pods do (the edit model is on it since
# 2026-12-02). It used to follow the project's ⚙ Run generation on, which is the Atlas Maker's
# setting: a project set to "My computer" for its renders sent 🎨's 20 GB edit model to a laptop.
RUN_ON = ("serverless", "rndPod", "local", "openai")
DEFAULT_RUN_ON = "serverless"
# OpenAI's GPT Image (`openai`): the pass sent to its image edit endpoint, not to a ComfyUI. On the
# owner's frame 80 (a black hoodie, the arm folded across it, the hand at the chin; 2026-12-10) each of
# 15 torso passes took the arm, hand and knee off and drew the hoodie behind them, where Qwen's best
# wording did on 1 seed of 6, and each of 4 head passes the glasses and the hand; ~$0.05 and 18–45 s a
# pass at medium (high: the same picture for ~20 % more and twice the time).
OPENAI_KEY_ENV = "OPENAI_IMAGE_API_KEY"
OPENAI_BASE = "https://api.openai.com/v1"
OPENAI_MODEL = "gpt-image-2.6-sunburst"
OPENAI_QUALITY = "medium"
OPENAI_SIZES = ((1024, 1024), (1024, 1536), (1536, 1024))
OPENAI_TIMEOUT = 300.0
OPENAI_TRIES = 3
# Its prompt is its mask (OpenAI: "entirely prompt-based"): it is told where to draw. Unnamed, its
# light went flat where it drew; named, it kept the frame's warm rim light.
OPENAI_ASK = (" Change only the area the mask leaves transparent, and match the light, rim light and "
              "shading of the picture round it.")
NO_OPENAI_KEY = (f"atlas-tool has no OpenAI key ({OPENAI_KEY_ENV}): redraw on RunPod serverless, or ask "
                 "an admin to set it on Railway.")
# What an R&D pod is sent: never the shared tunnel's Cloudflare Access token, which belongs to our
# own ComfyUI and must not reach RunPod's hosts.
POD_HEADERS = {"User-Agent": comfy.USER_AGENT}
POD_TIMEOUT = 10.0


def target_of(run_on: str, user: str) -> dict:
    """What `fill.json` records of where the passes run: the Rigger's pick (`RUN_ON`), and whose
    ComfyUI an HTTP one is. No address and no secret: those are read again when the job runs
    (`transport_for`). An R&D pod is picked now, by its id, among the pods RunPod reports running
    whose ComfyUI answers on a GPU; ValueError when none does, before anything is made or spent."""
    if run_on == "serverless":
        return {"transport": "serverless", "runOn": "serverless", "user": user or ""}
    if run_on == "rndPod":
        pod = running_rnd_pod()
        if not pod:
            raise ValueError("No R&D pod is running with its ComfyUI up: start one on the ComfyUI "
                             "page (/comfyui), or redraw on RunPod serverless.")
        return {"transport": "http", "runOn": "rndPod", "pod": pod["id"], "user": user or ""}
    if run_on == "local":
        return {"transport": "http", "runOn": "local", "user": user or ""}
    if run_on == "openai":
        if not openai_key():
            raise ValueError(NO_OPENAI_KEY)
        return {"transport": "openai", "runOn": "openai", "model": OPENAI_MODEL, "user": user or ""}
    raise ValueError("runOn is " + ", ".join(RUN_ON) + ".")


def from_project(run_on: str) -> str:
    """The project's ⚙ Run generation on (the Atlas Maker's `run_on`: `pod` is RunPod serverless,
    anything else the author's own ComfyUI) as a `RUN_ON`: for the cut's GPU background, which still
    follows it."""
    return "serverless" if run_on == "pod" else "local"


def gpu_comfy(url: str) -> bool:
    """A ComfyUI answering at `url` on a CUDA device: a pod with no GPU (a CPU volume reader) would
    take the passes and crawl through them."""
    try:
        stats = comfy.get_json(f"{url}/system_stats", POD_HEADERS, POD_TIMEOUT)
    except Exception:  # noqa: BLE001 — not answering = not a candidate
        return False
    devices = stats.get("devices") if isinstance(stats, dict) else None
    return any(isinstance(d, dict) and str(d.get("type") or "").lower() == "cuda" for d in devices or [])


def running_rnd_pod() -> dict | None:
    """The first pod RunPod reports RUNNING whose ComfyUI answers on a GPU, as `{id, name, url}`.
    Read-only: one GraphQL query and GETs (`runpod_control.running_pods`), never a resume."""
    import runpod_control

    for pod in runpod_control.running_pods():
        for url in pod.get("urls") or [pod.get("url")]:
            if url and gpu_comfy(str(url)):
                return {"id": str(pod["id"]), "name": str(pod.get("name") or pod["id"]), "url": str(url)}
    return None


def pod_base(pod_id: str) -> str | None:
    """Where the R&D pod `pod_id`'s ComfyUI answers now (its proxy port is probed, not assumed)."""
    import runpod_control

    return next((u for u in runpod_control.proxy_urls(pod_id) if gpu_comfy(u)), None)


def installed_as(want: str, have: list) -> list[str]:
    """How a ComfyUI names the model file `want` among its files `have`: a file installed in a
    subfolder (ComfyUI-Manager puts the edit model in `qwen-image-edit/`) is named with it."""
    return [h for h in have if isinstance(h, str) and h.replace("\\", "/").rsplit("/", 1)[-1] == want]


def transport_for(target: dict):
    if target.get("transport") == "cpu":
        raise RuntimeError("a patch fill runs on no GPU")
    if target.get("transport") == "serverless":
        return Serverless()
    if target.get("transport") == "openai":
        return OpenAI()
    if target.get("runOn") == "rndPod":
        pod = str(target.get("pod") or "")
        base = pod_base(pod) if pod else None
        if not base:
            raise RuntimeError(f"The R&D pod {pod} is not answering (stopped?): redraw on RunPod "
                               "serverless, or start it again on the ComfyUI page.")
        return Http(base, dict(POD_HEADERS))
    env = user_comfy_env(str(target.get("user") or "")) or {}
    base = (str(env.get("COMFY_URL") or "").strip().rstrip("/") or comfy.comfy_url())
    if not base:
        raise RuntimeError("Run generation on is 'My computer', and no ComfyUI address is set "
                           "(COMFY_URL).")
    return Http(base, comfy.routed_headers(comfy.cf_headers(), env))


class Http:
    """A ComfyUI over HTTP: the author's own through the tunnel, or an R&D pod (`POD_HEADERS`)."""

    kind = "http"
    TIMEOUT = 30.0

    def __init__(self, base: str, headers: dict) -> None:
        self.base = base.rstrip("/")
        self.headers = dict(headers)

    def _get(self, path: str) -> dict:
        return comfy.get_json(f"{self.base}{path}", self.headers, self.TIMEOUT)

    def _post(self, path: str, body: object) -> dict:
        return comfy.post_json(f"{self.base}{path}", body, self.headers, self.TIMEOUT)

    def models(self, files: dict = MODELS, node_needed: str = EDIT_NODE) -> dict:
        """The model `files` as this ComfyUI names them (a file installed in a subfolder is named with
        it), after checking `node_needed` is installed. `Missing` naming what is missing (never the
        address: it is stored with the job, and an author's quick tunnel URL is their only key); a
        ComfyUI that does not answer raises as urllib does, to be asked again."""
        try:
            if not self._get(f"/object_info/{node_needed}").get(node_needed):
                raise Missing(f"This ComfyUI has no {node_needed} node: update ComfyUI.")
            out = {}
            for (node, field), want in files.items():
                info = self._get(f"/object_info/{node}")
                hit = installed_as(want, info[node]["input"]["required"][field][0])
                if not hit:
                    raise Missing(f"This ComfyUI does not have {want} ({node}).")
                out[field] = hit[0]
            return out
        except (KeyError, IndexError, TypeError) as e:
            raise Missing(f"This ComfyUI answered its node list oddly ({e}).") from e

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
        # The queue first, then the history: ComfyUI moves a finished prompt from one to the other in
        # one step, so read the other way round, one finishing between the reads is in neither.
        queued = self._queued(pid)
        entry = comfy.history_entry(self.base, pid, self.headers, self.TIMEOUT)
        if entry is None:
            if queued:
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

    def _post_raw(self, path: str, body: object) -> None:
        """A POST whose answer is no JSON: ComfyUI answers `/queue` and `/interrupt` with an empty 200."""
        req = Request(f"{self.base}{path}", data=json.dumps(body).encode(), method="POST",
                      headers={"Content-Type": "application/json", **self.headers})
        with urlopen(req, timeout=self.TIMEOUT) as r:
            r.read()

    def cancel(self, ref: dict) -> None:
        pid = ref.get("promptId")
        if not pid:
            return
        try:
            running = any(isinstance(e, list) and len(e) > 1 and e[1] == pid
                          for e in self._get("/queue").get("queue_running") or [])
            if running:
                # This prompt only: a bare interrupt stops whatever runs, perhaps someone else's.
                self._post_raw("/interrupt", {"prompt_id": pid})
            self._post_raw("/queue", {"delete": [pid]})
        except (HTTPError, URLError, OSError, ValueError) as e:
            print(f"[rig-fill] could not cancel prompt {pid} ({e})", flush=True)


# A worker whose ComfyUI refuses the graph for a model file it does not have answers ComfyUI's own
# validation error (`value_not_in_list`): the loader's field and the file come after ~280 characters
# of JSON, past where the stored error used to be cut (2026-12-02: 16 parts "failed" on
# `…unet_name: 'qwen_image_edit_25`, the edit model not yet on the network volume).
_NO_FILE = re.compile(r"(\w+_name): '([^']+)' not in")


def worker_error(raw: str) -> str:
    """A serverless pass's error as the author reads it: a model file the worker lacks named first,
    else the worker's own words, cut to 300 characters."""
    hit = _NO_FILE.search(raw) if "value_not_in_list" in raw else None
    if hit:
        return (f"the GPU worker has no {hit.group(2)} ({hit.group(1)}): add it to the network "
                "volume, then redraw again")
    return raw[:300]


class Serverless:
    """The RunPod serverless endpoint: the job body carries the graph and its images; the worker
    answers the saved picture base64 (services/atlas-serverless)."""

    kind = "serverless"

    def models(self, files: dict = MODELS, node_needed: str = EDIT_NODE) -> dict:
        # A serverless worker cannot be asked for its files; a missing one fails the job there.
        return {field: name for (_node, field), name in files.items()}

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
            return "failed", f"RunPod job {status}: {worker_error(str(st.get('error') or ''))}", usage
        if status != "COMPLETED":
            return "running", None, None
        out = st.get("output") or {}
        if isinstance(out, dict) and out.get("error"):
            return "failed", worker_error(str(out.get("error"))), usage
        images = (out or {}).get("images") or []
        mine = [im for im in images if str(im.get("filename", "")).startswith(ref.get("prefix", ""))]
        chosen = (mine or images or [None])[0]
        if not chosen or not chosen.get("image"):
            return "failed", "the RunPod job answered no picture", usage
        return "done", base64.b64decode(chosen["image"]), usage

    def cancel(self, ref: dict) -> None:
        import batch_atlas

        batch_atlas.runpod_cancel(ref["jobId"], ref.get("endpoint") or "")


def openai_key() -> str:
    """atlas-tool's OpenAI key (OPENAI_IMAGE_API_KEY), read when it is needed; "" for none."""
    return (os.environ.get(OPENAI_KEY_ENV) or "").strip()


def openai_fit(w: int, h: int) -> tuple[tuple[int, int], tuple[int, int, int, int]]:
    """Where a pass's picture (`w` × `h`) goes in a GPT Image request: the size of OPENAI_SIZES
    nearest its shape (a limb's is past the 3:1 a free size may be), and the box `(x, y, w, h)` it is
    scaled into there, centred, white round it."""
    W, H = min(OPENAI_SIZES, key=lambda s: abs(math.log(s[0] / s[1] * h / w)))
    k = min(W / w, H / h)
    sw, sh = min(W, max(1, round(w * k))), min(H, max(1, round(h * k)))
    return (W, H), ((W - sw) // 2, (H - sh) // 2, sw, sh)


def openai_request(shown: bytes, mask: bytes) -> tuple[bytes, bytes, list[int]]:
    """A pass as GPT Image takes it: its picture fitted (`openai_fit`) on white, and a mask the same
    size, transparent where the pass's own mask lets it draw (any strength past 0), opaque elsewhere;
    and `[w, h, x, y, sw, sh]`, where the picture went (`openai_answer`)."""
    rgb = picture(shown)
    h, w = rgb.shape[:2]
    (W, H), (x, y, sw, sh) = openai_fit(w, h)
    page = np.full((H, W, 3), 255, np.uint8)
    page[y:y + sh, x:x + sw] = _resized(rgb, (sw, sh))
    m = np.array(Image.open(io.BytesIO(mask)).convert("L")) > 0
    edit = cv2.resize(m.astype(np.uint8), (sw, sh), interpolation=cv2.INTER_NEAREST) > 0
    alpha = np.full((H, W), 255, np.uint8)
    alpha[y:y + sh, x:x + sw][edit] = 0
    return _png(page), _png(np.dstack([np.full((H, W, 3), 255, np.uint8), alpha])), [w, h, x, y, sw, sh]


def openai_answer(blob: bytes, at: list[int]) -> bytes:
    """GPT Image's picture back at the size of the pass's own (`at` from `openai_request`), as PNG."""
    w, h, x, y, sw, sh = at
    (W, H), _box = openai_fit(w, h)
    rgb = picture(blob)
    if rgb.shape[:2] != (H, W):
        rgb = cv2.resize(rgb, (W, H), interpolation=cv2.INTER_AREA)
    return _png(_resized(rgb[y:y + sh, x:x + sw], (w, h)))


def openai_error(e: Exception) -> str:
    """What OpenAI's refusal says, for the author: its own message, the key never in it."""
    if isinstance(e, HTTPError):
        try:
            err = json.loads(e.read().decode("utf-8", "replace")).get("error") or {}
        except (ValueError, OSError, AttributeError):
            err = {}
        said = str(err.get("message") or e.reason or "")
        if e.code == 401:
            return f"OpenAI refused atlas-tool's key ({OPENAI_KEY_ENV}): it was revoked or mistyped"
        return f"OpenAI answered {e.code}: {said}"[:300]
    return f"OpenAI did not answer ({str(e)[:200]})"


class OpenAI:
    """OpenAI's image edit endpoint (GPT Image, OPENAI_MODEL at OPENAI_QUALITY), the key atlas-tool's
    env only (OPENAI_IMAGE_API_KEY). It is handed the pass the graph states — its picture, its mask
    and its instruction, OPENAI_ASK added — so every target is given the same pass; it masks by its
    prompt, not exactly, which costs nothing here, as only the made pixels are taken. It answers in
    the same request: `submit` waits for the picture (20–45 s) and `poll` hands it over. A container
    that restarts in between has lost it, and the pass is sent again (`Lost`)."""

    kind = "openai"

    def __init__(self) -> None:
        self._got: dict[str, tuple[bytes, dict]] = {}

    def _call(self, req: Request) -> dict:
        last: Exception | None = None
        for i in range(OPENAI_TRIES):
            try:
                with urlopen(req, timeout=OPENAI_TIMEOUT) as r:
                    return json.loads(r.read())
            except HTTPError as e:
                if e.code not in (429, 500, 502, 503, 504) or i == OPENAI_TRIES - 1:
                    raise RuntimeError(openai_error(e)) from e
                last = e
            except (URLError, OSError) as e:
                last = e
            if i < OPENAI_TRIES - 1:
                _sleep(5.0 * (i + 1))
        raise RuntimeError(openai_error(last or RuntimeError("no answer")))

    def models(self, files: dict = MODELS, node_needed: str = EDIT_NODE) -> dict:
        """The graph's model names (the graph states the pass; OpenAI runs none of them), once OpenAI
        has taken the key and has OPENAI_MODEL for it. Any other `files` (SAM's) are `Missing`: OpenAI
        runs no ComfyUI node, so the torso's pass runs unchecked by SAM."""
        if files is not MODELS:
            raise Missing(f"OpenAI runs no {node_needed}")
        key = openai_key()
        if not key:
            raise Missing(NO_OPENAI_KEY)
        try:
            self._call(Request(f"{OPENAI_BASE}/models/{OPENAI_MODEL}",
                               headers={"Authorization": f"Bearer {key}"}))
        except RuntimeError as e:
            raise Missing(str(e)) from e
        return {field: name for (_node, field), name in MODELS.items()}

    def submit(self, g: dict, images: dict) -> dict:
        key = openai_key()
        if not key:
            raise RuntimeError(NO_OPENAI_KEY)
        image, mask, at = openai_request(images[g["load"]["inputs"]["image"]],
                                         images[g["mask_img"]["inputs"]["image"]])
        (W, H), _box = openai_fit(at[0], at[1])
        b = uuid.uuid4().hex
        fields = {"model": OPENAI_MODEL, "quality": OPENAI_QUALITY, "size": f"{W}x{H}", "n": "1",
                  "prompt": g["pos"]["inputs"]["prompt"] + OPENAI_ASK}
        body = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
                        for k, v in fields.items())
        for name, data in (("image", image), ("mask", mask)):
            body += (f'--{b}\r\nContent-Disposition: form-data; name="{name}"; filename="{name}.png"\r\n'
                     "Content-Type: image/png\r\n\r\n").encode() + data + b"\r\n"
        body += f"--{b}--\r\n".encode()
        t0 = _now()
        got = self._call(Request(f"{OPENAI_BASE}/images/edits", data=body, method="POST", headers={
            "Authorization": f"Bearer {key}", "Content-Type": f"multipart/form-data; boundary={b}"}))
        try:
            blob = base64.b64decode(got["data"][0]["b64_json"])
        except (KeyError, IndexError, TypeError, ValueError) as e:
            raise RuntimeError("OpenAI answered no picture") from e
        u = got.get("usage") or {}
        usage = {"seconds": round(_now() - t0, 3), "inputTokens": int(u.get("input_tokens") or 0),
                 "outputTokens": int(u.get("output_tokens") or 0)}
        rid = uuid.uuid4().hex
        self._got[rid] = (openai_answer(blob, at), usage)
        return {"openai": rid}

    def poll(self, ref: dict) -> tuple[str, object, dict | None]:
        got = self._got.pop(str(ref.get("openai") or ""), None)
        if got is None:
            raise Lost("this container has no answer from OpenAI for the pass (it restarted)")
        return "done", got[0], got[1]

    def cancel(self, ref: dict) -> None:
        self._got.pop(str(ref.get("openai") or ""), None)


# --- records ---------------------------------------------------------------------------------------


def _prefix() -> str:
    """`<client>/<project>` of the calling thread, without hydrating its staging."""
    return project_paths.r2_project_prefix(project_paths.r2_slug(project_paths.client_name()),
                                           project_paths.r2_slug(project_paths.project_name()))


def fill_root(prefix: str, job: str, fid: str) -> str:
    return f"{prefix}/rig-from-frame/{job}/fill/{fid}"


def _pointer(prefix: str, fid: str) -> str:
    return f"{prefix}/_jobs/rigfill/{fid}.json"


def input_key(root: str, part: str, k: int) -> str:
    """What pass `k` of a part is shown: the first `<part>.in.png` (the page shows it), the rest
    numbered."""
    return f"{root}/{part}.in.png" if k == 0 else f"{root}/{part}.in{k}.png"


def output_key(root: str, part: str, k: int) -> str:
    """The model's picture of High detail pass `k`, kept until the last one is stitched."""
    return f"{root}/{part}.out{k}.png"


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


def made_of(made: dict, part: str) -> np.ndarray:
    """What a pass redraws of a part (`rig_frame_parts.build`'s): the pixels it covers that are not
    the frame's own, but for its `rim` (made only by the warp's blur of its own soft outline: nothing
    covers them). Taken as made, a part's whole outline was redrawn and blended up to `reach_of` px
    deep against the white it is shown on: 495 px of it round the owner's NellyRigtest head (frame
    80, 2026-12-04), a light fringe down its jaw."""
    img, known = made["images"][part], made["known"][part]
    return (img[..., 3] > 0) & ~known & ~made["rim"][part]


def _not_redrawn(part: str, hosts: set, count: int) -> str:
    """Why 🎨 leaves a part on its CPU fill, or "" when it redraws it."""
    if part in hosts:
        return "a prop: nothing behind it is made"
    if not count:
        return "hides nothing"
    if count < MIN_MADE:
        return f"hides {count} px: the CPU fill paints a seam that thin"
    return ""


def canvas_print(img: np.ndarray, known: np.ndarray) -> str:
    """A part's canvas as a redraw is made on it — its pixels, CPU fill and all, and which of them are
    the frame's own — as a short hash. Each redraw records its part's (`canvas`); `check` gives the
    canvas made now, so the page tells a redraw that still fits the part from one made on an earlier
    cut (a touch-up, a re-cut, another frame, a joint or a module set changed it since)."""
    h = hashlib.sha256(np.asarray(img.shape, np.int64).tobytes())
    h.update(np.ascontiguousarray(img).tobytes())
    h.update(np.packbits(known).tobytes())
    return h.hexdigest()[:16]


def check(payload: dict, *, prefix: str) -> dict:
    """The open cut's parts as a redraw would be made on them now — the parts job's request without a
    sheet, as `start` takes it — for the page to show each part's CPU fill as the cut stands and to
    tell which of its redraws still fit: per part its canvas's print (`canvas`), the pixels it makes
    (`made_px`), why 🎨 would leave it on its CPU fill (`skipped`), and its canvas as a PNG data URL
    (`cpu`) but for a prop's (a part that hides nothing is shown as it stands); with the redraw's
    REDRAW_VERSION. Seconds of CPU; nothing is written. ValueError for anything the author can fix."""
    v = P.validate({k: x for k, x in payload.items() if k != "cutEtag"}, sheet=False)
    made, cut = P.build(v, project_prefix=prefix, get=storage.get)
    hosts = {p["name"] for p in cut.get("props") or [] if p.get("take", True)}
    parts = {}
    for n in [x for x in v["order"] if x in made["images"]]:
        img, known = made["images"][n], made["known"][n]
        count = int(made_of(made, n).sum())
        rec = {"canvas": canvas_print(img, known), "made_px": count}
        why = _not_redrawn(n, hosts, count)
        if why:
            rec["skipped"] = why
        if count or n not in hosts:
            rec["cpu"] = "data:image/png;base64," + base64.b64encode(_png(img)).decode("ascii")
        parts[n] = rec
    return {"redraw": REDRAW_VERSION, "parts": parts}


def start(payload: dict, *, prefix: str, user: str, run: bool = True) -> dict:
    """Queue the GPU redraw of a cut's parts. `payload` is the parts job's request without a sheet
    (the launcher's placement), plus `parts` (the parts to redraw, default every part that makes at
    least MIN_MADE pixels), `seed`, `cutEtag` (the cut's `cut.json` ETag the page shows) and `runOn`
    (`RUN_ON`, default DEFAULT_RUN_ON). The canvases are made and stored at once (seconds of CPU); the
    passes run on a thread. A part asked for that hides too little is left on its CPU fill, said in
    `skipped`; when that leaves nothing, nothing is queued or stored and the answer is
    `{"fill": None, "skipped": …}`: the owner's ↻ on a part that hid nothing since a re-cut failed
    with an error, every time (NellyRigtest frame 80, 2026-12-11). ValueError for anything the
    author can fix."""
    v = P.validate({k: x for k, x in payload.items()
                    if k not in ("parts_to_redraw", "seed", "cutEtag", "quality", "runOn")}, sheet=False)
    quality = payload.get("quality", "standard")
    if quality not in QUALITIES:
        raise ValueError("quality is " + " or ".join(QUALITIES) + ".")
    run_on = payload.get("runOn", DEFAULT_RUN_ON)
    if run_on not in RUN_ON:
        raise ValueError("runOn is " + ", ".join(RUN_ON) + ".")
    only = payload.get("parts_to_redraw")
    if only is not None and not (isinstance(only, list) and only and all(isinstance(n, str) for n in only)):
        raise ValueError("parts_to_redraw names the parts to redraw.")
    seed = payload.get("seed")
    if seed is None:
        seed = int.from_bytes(os.urandom(4), "big")
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2 ** 53:
        raise ValueError("seed is a whole number.")
    cut_etag = payload.get("cutEtag")
    if cut_etag is not None and not isinstance(cut_etag, str):
        raise ValueError("cutEtag is the cut's ETag or null.")
    # One redraw of a cut at a time: a second tab, a second author or a launcher retry after a slow
    # answer would otherwise pay for the same passes twice. A patch fill (no GPU) has its own turn.
    if running_fill(prefix, v["job"], patch=quality == "patch"):
        raise ValueError("A redraw of this cut is still running: wait for it to finish.")
    target = {"transport": "cpu", "user": user or ""} if quality == "patch" else target_of(run_on, user)
    made, cut = P.build(v, project_prefix=prefix, get=storage.get)
    hosts = {p["name"] for p in cut.get("props") or [] if p.get("take", True)}
    unknown = sorted(set(only or []) - set(made["images"]))
    if unknown:
        raise ValueError("No part " + ", ".join(unknown) + " is made from this cut.")
    parts, skipped = {}, {}
    for n in [x for x in v["order"] if x in made["images"]]:
        img = made["images"][n]
        mask = made_of(made, n)
        count = int(mask.sum())
        if only is not None and n not in only:
            continue
        why = _not_redrawn(n, hosts, count)
        if why:
            skipped[n] = why
        else:
            parts[n] = (img, mask, count)
    if not parts:
        return {"fill": None, "job": v["job"], "skipped": skipped}
    if len(parts) > MAX_PARTS:
        raise ValueError(f"At most {MAX_PARTS} parts are redrawn at once.")
    fid = f"fill-{uuid.uuid4().hex[:12]}"
    root = fill_root(prefix, v["job"], fid)
    recs = {}
    for i, (n, (img, mask, count)) in enumerate(parts.items()):
        seen = made["seen"][n] if removes(n) else None
        storage.put(f"{root}/{n}.cpu.png", _png(img), "image/png")
        storage.put(f"{root}/{n}.mask.png", _png(mask.astype(np.uint8) * 255), "image/png")
        w, h = img.shape[1], img.shape[0]
        standard = round(pass_seconds(scaled_size(w, h)))
        recs[n] = {"status": "queued", "seed": (seed + i) % 2 ** 53, "made_px": count,
                   "canvas": canvas_print(img, made["known"][n]),
                   "size": [w, h], "scaled": list(scaled_size(w, h)), "attempts": 0, "passes": 1,
                   "estSeconds": standard, "standardSeconds": standard}
        if n in made["hides"]:
            recs[n]["hides"] = made["hides"][n]
        if made["covers"].get(n):
            recs[n]["covers"] = made["covers"][n]
        if quality == "patch":
            recs[n].update(estSeconds=0)
            continue
        if seen is not None:
            recs[n]["removes"] = True
            storage.put(f"{root}/{n}.seen.png", _png(seen), "image/png")
        if quality == "detail":
            crops = plan_crops(mask)
            for k, crop in enumerate(crops):
                storage.put(input_key(root, n, k), _png(pass_input(img, mask, crop, seen)), "image/png")
            recs[n].update(crops=crops, crop=0, passes=len(crops),
                           estSeconds=round(sum(pass_seconds(c["size"]) for c in crops)))
        else:
            storage.put(input_key(root, n, 0), _png(pass_input(img, mask, None, seen)), "image/png")
    doc = {
        "version": 1, "redraw": REDRAW_VERSION, "fill": fid, "job": v["job"], "cutEtag": cut_etag,
        "by": user or "",
        "made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(_now())), "madeAt": _now(),
        "status": "queued", "quality": quality,
        "target": target,
        "parts": recs, "skipped": skipped,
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
    hold = _take(prefix, fid)
    if not isinstance(hold, Hold):
        return hold
    if wait:
        _work(prefix, job, fid, hold)
    else:
        threading.Thread(target=_work, args=(prefix, job, fid, hold), daemon=True,
                         name=f"rig-fill-{fid}").start()
    return "adopted"


def _take(prefix: str, fid: str) -> "Hold | str":
    """This container's lease on job `fid`, or why not: `"busy"` (it runs here) or `"held"`."""
    with _LIVE_LOCK:
        if fid in _LIVE:
            return "busy"
        _LIVE.add(fid)
    hold = Hold(prefix, fid)
    if not hold.acquired:
        with _LIVE_LOCK:
            _LIVE.discard(fid)
        return "held"
    return hold


def _work(prefix: str, job: str, fid: str, hold: Hold) -> None:
    root = fill_root(prefix, job, fid)
    key = f"{root}/fill.json"
    try:
        doc, _ = _read(key)
        if not doc or doc.get("status") == "done":
            return
        _cas(key, lambda d: None if d.get("status") == "done" else {**d, "status": "running"})
        if doc.get("quality") == "patch":
            with _CPU:
                for n in list(doc["parts"]):
                    if hold.lost:
                        return
                    _patch_part(key, root, n)
            return
        try:
            transport = transport_for(doc.get("target") or {})
        except Exception as e:  # noqa: BLE001 — the parts not yet submitted keep their CPU fill
            _fail_queued(key, str(e)[:400])
            return
        # A pass already in flight holds a GPU already: it is collected at once, never left waiting
        # behind another job's turn (its record could expire meanwhile and be paid for again).
        for n, rec in doc["parts"].items():
            if rec["status"] == "submitted" and not hold.lost:
                _pass(key, root, n, transport, None, hold)
        with _GPU:
            models = _models(transport)
            if isinstance(models, str):
                _fail_queued(key, models)
                return
            if any(r.get("removes") and kind_of(n) in ARM_CHECKED for n, r in doc["parts"].items()):
                sam = _models(transport, SAM_FILES, SAM_NODE)
                if isinstance(sam, dict):
                    models = {**models, "sam": sam}
                else:
                    print(f"[rig-fill] {fid}: the torso's pass runs unchecked ({sam[:200]})", flush=True)
            for n in list(doc["parts"]):
                if hold.lost:
                    return
                _pass(key, root, n, transport, models, hold)
    except Exception as e:  # noqa: BLE001 — a job that cannot go on is left for the next read
        print(f"[rig-fill] {fid} stopped ({e})", flush=True)
    finally:
        if not hold.lost:
            _close(key, prefix, fid)
        hold.release()
        with _LIVE_LOCK:
            _LIVE.discard(fid)


def _patch_part(key: str, root: str, part: str) -> None:
    """One part's patch fill to an end: its made pixels filled from its own (`rig_frame_fill_patch`)
    in a child process stopped at PATCH_TIMEOUT_SECONDS, the frame's own pixels and the silhouette
    kept; a fill that fails or overruns fails the part, which keeps its CPU fill. Run again from the
    start when the job is resumed: it costs no GPU."""
    doc, _ = _read(key)
    rec = (doc or {}).get("parts", {}).get(part)
    if not rec or rec["status"] in SETTLED:
        return
    t0 = _now()
    try:
        img = _canvas_of(root, part)
        made = _mask_of(root, part)
        rgb = patch.capped(img[..., :3], made, img[..., 3] == 255, PATCH_TIMEOUT_SECONDS)
    except (patch.Failed, RuntimeError, OSError, ValueError) as e:
        _set_part(key, part, status="failed", error=f"{str(e)[:300]}: the CPU fill stays")
        return
    after = img.copy()
    after[made, :3] = rgb[made]
    storage.put(f"{root}/{part}.gpu.png", _png(after), "image/png")
    _set_part(key, part, status="done", seconds=round(_now() - t0, 1))


def _models(transport, *want) -> "dict | str":
    """The model files on the target (the edit model's, or `want`: other files and the node they need),
    or why they cannot be had there: a missing node or file at once; a target that does not answer,
    after MODEL_TRIES asks, backing off."""
    last: Exception | None = None
    for i in range(MODEL_TRIES):
        try:
            return transport.models(*want)
        except Missing as e:
            return str(e)[:400]
        except Exception as e:  # noqa: BLE001 — a blip is asked again; the reason is kept
            last = e
            if i < MODEL_TRIES - 1:
                _sleep(min(60.0, 5.0 * 3 ** i))
    return f"the GPU service did not answer ({str(last)[:200]}): the CPU fill stays"


def _fail_queued(key: str, why: str) -> None:
    """The parts not yet submitted fail with `why`; one in flight is left to be collected."""
    def mutate(doc: dict) -> dict:
        for rec in doc["parts"].values():
            if rec["status"] == "queued":
                rec.update(status="failed", error=why)
        return doc

    _cas(key, mutate)


def _close(key: str, prefix: str, fid: str) -> None:
    doc, _ = _read(key)
    if not doc or any(r["status"] not in SETTLED for r in doc["parts"].values()):
        return
    if doc.get("status") != "done":
        _cas(key, lambda d: {**d, "status": "done", "finishedAt": _now()})
    storage.delete(_pointer(prefix, fid))


def _get(key: str, tries: int = 3) -> bytes:
    """An object this job wrote, read again on a passing failure: a paid pass is not failed for one."""
    for i in range(tries):
        try:
            got = storage.get(key)
            if got is not None:
                return got
        except Exception as e:  # noqa: BLE001 — asked again
            print(f"[rig-fill] could not read {key} ({e})", flush=True)
        if i < tries - 1:
            _sleep(2.0 * (i + 1))
    raise RuntimeError(f"{key.rsplit('/', 1)[-1]} could not be read")


def _pass(key: str, root: str, part: str, transport, models: dict | None, hold: Hold) -> None:
    """One part's pass to an end: submitted (or re-attached to), awaited, collected. With no `models`
    only a pass already in flight is collected."""
    while True:
        doc, _ = _read(key)
        rec = (doc or {}).get("parts", {}).get(part)
        if not rec or rec["status"] in SETTLED:
            return
        if needs_submit(rec):
            if models is None:
                return
            if rec["attempts"] >= ATTEMPTS:
                _set_part(key, part, status="failed", error="lost by the GPU service twice")
                return
            crops, k = rec.get("crops"), int(rec.get("crop") or 0)
            prefix = f"ftr_{doc['fill']}_{part}" + (f"_c{k}" if crops else "")
            made, img = _mask_of(root, part), _canvas_of(root, part)
            remove = bool(rec.get("removes"))
            core = DENOISE if remove else core_of(part)
            grow = reach_of(remove)
            shown = _get(input_key(root, part, k))
            images = {f"{prefix}.png": shown,
                      f"{prefix}_start.png": shown if remove else _png(
                          crop_start(img, made, crops[k]) if crops else start_input(img, made)),
                      f"{prefix}_mask.png": _png(crop_mask(made, crops[k], core, grow) if crops
                                                 else model_mask(made, core, grow))}
            g = graph(f"{prefix}.png", f"{prefix}_start.png", f"{prefix}_mask.png",
                      prompt_for(part, "detail" if crops else "standard", rec.get("hides") or (), remove,
                                 rec.get("covers") or ()),
                      rec["seed"] + k, models, prefix, core, REMOVE_DENOISE if remove else DENOISE,
                      models.get("sam") if remove and kind_of(part) in ARM_CHECKED else None)
            try:
                ref = transport.submit(g, images)
            except Exception as e:  # noqa: BLE001 — the part keeps its CPU fill
                _set_part(key, part, status="failed", error=f"not submitted: {str(e)[:300]}")
                return
            rec = {**rec, "status": "submitted", "ref": {**ref, "prefix": prefix},
                   "submittedAt": _now(), "attempts": rec["attempts"] + 1}
            try:
                if not record_submission(key, part, rec):
                    print(f"[rig-fill] {part}: its submission was not recorded; awaiting it anyway",
                          flush=True)
            except Exception as e:  # noqa: BLE001 — the pass is paid for: awaited all the same
                print(f"[rig-fill] {part}: its submission was not recorded ({e}); awaiting it anyway",
                      flush=True)
        state, got, usage = _await(transport, rec, hold)
        if state == "lost":
            try:
                transport.cancel(rec["ref"])
            except Exception as e:  # noqa: BLE001 — sent again whatever the cancel did
                print(f"[rig-fill] cancel before resending failed ({e})", flush=True)
            _set_part(key, part, status="queued", ref=None, error=str(got)[:300])
            if models is None:
                return
            continue
        if state == "stop":
            return
        extra = {"usage": _summed(rec.get("usage"), usage)} if usage else {}
        crops, k = rec.get("crops"), int(rec.get("crop") or 0)
        seconds = round(float(rec.get("seconds") or 0) + _now() - float(rec["submittedAt"]), 1)
        if state == "done" and crops and k + 1 < len(crops):
            storage.put(output_key(root, part, k), got, "image/png")
            _set_part(key, part, status="queued", crop=k + 1, ref=None, attempts=0, seconds=seconds,
                      **extra)
            continue
        if state == "done":
            try:
                img = _canvas_of(root, part)
                made = _mask_of(root, part)
                remove = bool(rec.get("removes"))
                if crops:
                    blobs = [_get(output_key(root, part, i)) for i in range(k)] + [got]
                    after = detail_after(img, made, crops, [picture(b) for b in blobs], int(rec["seed"]),
                                         remove)
                else:
                    blobs = [got]
                    after = after_of(img, made, got, remove)
                seen = _seen_of(root, part) if remove else None
                found = found_at(img, crops, [found_of(b) for b in blobs]) if seen is not None else None
            except Exception as e:  # noqa: BLE001 — an unreadable picture fails this part only
                _set_part(key, part, status="failed", error=f"the picture could not be read: {e}", **extra)
                return
            if seen is None:
                storage.put(f"{root}/{part}.gpu.png", _png(after), "image/png")
                _set_part(key, part, status="done", seconds=seconds, **extra)
                return
            kept = [*(rec.get("kept") or []), round(kept_of(after, seen, made), 3)]
            ended = [*(rec.get("ended") or []), round(ended_of(img, after, made), 3)]
            armed = [*(rec.get("armed") or []),
                     None if found is None else round(armed_of(img, after, made, found), 3)]
            best = rec.get("best")
            removed = kept[-1] <= KEPT_MAX and (armed[-1] is None or armed[-1] <= ARM_MAX)
            if removed and (best is None or ended[-1] < ended[best]):
                storage.put(f"{root}/{part}.gpu.png", _png(after), "image/png")
                best = len(kept) - 1
            extra.update(kept=kept, ended=ended, armed=armed, **({} if best is None else {"best": best}))
            if (best == len(kept) - 1 and ended[-1] <= ENDED_MAX) or len(kept) >= REMOVE_TRIES:
                if best is None:
                    _set_part(key, part, status="failed", seconds=seconds, **extra,
                              error=redrew_covers(rec.get("covers") or ()))
                else:
                    _set_part(key, part, status="done", seconds=seconds, **extra)
                return
            _set_part(key, part, status="queued", crop=0, ref=None, attempts=0,
                      seed=(int(rec["seed"]) + RESEED) % 2 ** 53, seconds=seconds, **extra)
            continue
        else:
            _set_part(key, part, status="failed", error=str(got)[:400], **extra)
        return


def _summed(before: dict | None, now: dict) -> dict:
    """A part's billed use over its passes so far: each pass's seconds (and OpenAI's tokens) added up."""
    if not isinstance(before, dict):
        return now
    out = {**now}
    for k in ("seconds", "executionSeconds", "delaySeconds", "inputTokens", "outputTokens"):
        if isinstance(before.get(k), (int, float)) and isinstance(now.get(k), (int, float)):
            out[k] = round(float(before[k]) + float(now[k]), 3)
    return out


def record_submission(key: str, part: str, rec: dict) -> dict | None:
    """The pass's submission in `fill.json`, so a container that replaces this one re-attaches to it."""
    return _set_part(key, part, **{k: rec[k] for k in ("status", "ref", "submittedAt", "attempts")})


def timed_out(since: float) -> bool:
    """A pass submitted at `since` has run past PART_TIMEOUT_SECONDS: cold starts included."""
    return _now() - since > PART_TIMEOUT_SECONDS


def needs_submit(rec: dict) -> bool:
    """A pass recorded as submitted is in flight somewhere: it is awaited, never submitted again."""
    return rec["status"] != "submitted"


def _mask_of(root: str, part: str) -> np.ndarray:
    m = np.array(Image.open(io.BytesIO(_get(f"{root}/{part}.mask.png"))))
    return (m[..., 0] if m.ndim == 3 else m) > 127


def _canvas_of(root: str, part: str) -> np.ndarray:
    """The part's canvas as the CPU filled it (`<part>.cpu.png`), RGBA."""
    return np.array(Image.open(io.BytesIO(_get(f"{root}/{part}.cpu.png"))).convert("RGBA"))


def _seen_of(root: str, part: str) -> np.ndarray | None:
    """The part as the frame shows it (`<part>.seen.png`, a remove pass's), RGBA; None for a job made
    before it was kept, or one it cannot be read for: that pass is taken as it comes."""
    try:
        blob = storage.get(f"{root}/{part}.seen.png")
    except Exception:  # noqa: BLE001 — a paid pass is not failed for its check
        return None
    return np.array(Image.open(io.BytesIO(blob)).convert("RGBA")) if blob else None


def redrew_covers(covers: list[str] | tuple) -> str:
    """Why a part each of whose REMOVE_TRIES passes drew back what covers it keeps its CPU fill."""
    return (f"each of its {REMOVE_TRIES} passes drew {said_covers(covers) or 'what covers it'} back "
            "instead of removing it: the CPU fill stays. ↻ tries new seeds")


def lost_for_good(since: float, lost_since: float) -> bool:
    """A pass the target does not know: lost once past the grace after its submission and not known
    for LOST_RECHECK_SECONDS on end."""
    now = _now()
    return now - since > LOST_GRACE_SECONDS and now - lost_since >= LOST_RECHECK_SECONDS


def _await(transport, rec: dict, hold: Hold) -> tuple[str, object, dict | None]:
    """Poll one pass to an answer: `("done", picture, usage)`, `("failed", why, usage)`, `("lost",
    why, None)` (`lost_for_good`) or `("stop", …)` (another container took the job). Past
    PART_TIMEOUT_SECONDS from its submission it is cancelled and failed."""
    ref, since = rec["ref"], float(rec.get("submittedAt") or _now())
    wait = POLL_FIRST
    lost_since: float | None = None
    while True:
        if hold.lost:
            return "stop", None, None
        try:
            state, got, usage = transport.poll(ref)
            lost_since = None
        except Lost as e:
            lost_since = _now() if lost_since is None else lost_since
            if lost_for_good(since, lost_since):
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


def last_active(doc: dict) -> float:
    """When the job last did anything: made, or a pass submitted (a job waiting its turn is not old)."""
    return max([float(doc.get("madeAt") or 0)]
               + [float(r.get("submittedAt") or 0) for r in (doc.get("parts") or {}).values()])


def _expire(prefix: str, job: str, fid: str, doc: dict) -> None:
    """A job nobody has run for RESUME_WINDOW_HOURS: its passes in flight cancelled where the target
    still knows them, every part not finished failed, the job closed and its pointer dropped — so a
    page never waits on it again. Under the job's lease."""
    key = f"{fill_root(prefix, job, fid)}/fill.json"
    try:
        transport = transport_for(doc.get("target") or {})
    except Exception:  # noqa: BLE001 — nothing to cancel on a target that cannot be named
        transport = None
    for rec in doc["parts"].values():
        if rec["status"] == "submitted" and rec.get("ref") and transport is not None:
            try:
                transport.cancel(rec["ref"])
            except Exception as e:  # noqa: BLE001 — closed whatever the cancel did
                print(f"[rig-fill] {fid}: cancel failed ({e})", flush=True)

    def mutate(d: dict) -> dict:
        for r in d["parts"].values():
            if r["status"] not in SETTLED:
                r.update(status="failed", error="not finished in time: the CPU fill stays")
        return {**d, "status": "done", "finishedAt": _now()}

    _cas(key, mutate)
    storage.delete(_pointer(prefix, fid))


def _resume(prefix: str, job: str, fid: str, doc: dict) -> str:
    """Take on a job nobody runs (its container gone): `"adopted"`, `"expired"` (closed: nobody ran it
    for RESUME_WINDOW_HOURS), or why not (`"done"`, `"busy"`, `"held"`)."""
    if doc.get("status") == "done":
        return "done"
    with _LIVE_LOCK:
        if fid in _LIVE:
            return "busy"
    if _held_elsewhere(prefix, fid):
        return "held"
    if _now() - last_active(doc) > RESUME_WINDOW_HOURS * 3600:
        hold = _take(prefix, fid)
        if not isinstance(hold, Hold):
            return hold
        try:
            _expire(prefix, job, fid, doc)
        finally:
            hold.release()
            with _LIVE_LOCK:
                _LIVE.discard(fid)
        return "expired"
    return adopt(prefix, job, fid)


def view(prefix: str, job: str, fid: str) -> dict | None:
    """One job as a status read answers it. A job left unfinished with nobody holding it is taken
    on here (or closed when too old), so reading it is enough to resume it."""
    key = f"{fill_root(prefix, job, fid)}/fill.json"
    doc, _ = _read(key)
    if not doc:
        return None
    if _resume(prefix, job, fid, doc) == "expired":
        doc, _ = _read(key)
    return doc


def _fill_ids(prefix: str, job: str) -> list[str]:
    out = []
    for pref in storage.list_prefixes(f"{prefix}/rig-from-frame/{job}/fill/", complete=False):
        fid = pref.rstrip("/").rsplit("/", 1)[-1]
        if FILL_ID.match(fid):
            out.append(fid)
    return out


def listing(prefix: str, job: str, limit: int = 8) -> list[dict]:
    """The cut's redraws, newest first."""
    out = [d for d in (view(prefix, job, fid) for fid in _fill_ids(prefix, job)) if d]
    out.sort(key=lambda d: float(d.get("madeAt") or 0), reverse=True)
    return out[:limit]


def running_fill(prefix: str, job: str, *, patch: bool = False) -> str | None:
    """A redraw of the cut that has not finished (and is not too old to): its id, else None. A
    patch fill (`patch`) and a GPU redraw are each one at a time, apart: neither waits on the other."""
    for fid in _fill_ids(prefix, job):
        doc, _ = _read(f"{fill_root(prefix, job, fid)}/fill.json")
        if (doc and doc.get("status") != "done" and (doc.get("quality") == "patch") == patch
                and _now() - last_active(doc) <= RESUME_WINDOW_HOURS * 3600):
            return fid
    return None


def resume_orphans(*, wait: bool = False) -> list[str]:
    """At boot: take on every job the last container left unfinished, and look again, once their
    leases can have expired, at the ones it still held (a rolling deploy overlaps the two). Never
    raises."""
    adopted: list[str] = []
    held: list[tuple[str, str, str]] = []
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
                if not doc:
                    storage.delete(item["key"])
                    continue
                got = _resume(prefix, job, fid, doc)
                if got == "adopted":
                    adopted.append(fid)
                elif got == "held":
                    held.append((prefix, job, fid))
        except Exception as e:  # noqa: BLE001 — one project must not stop the rest
            print(f"[rig-fill] could not scan {prefix} ({e})", flush=True)
    if adopted:
        print(f"[rig-fill] resuming {len(adopted)} redraw(s) the last container left: "
              f"{', '.join(adopted)}", flush=True)
    if held:
        if wait:
            _recheck_deferred(held)
        else:
            threading.Thread(target=_recheck_deferred, args=(held,), daemon=True,
                             name="rig-fill-resume-deferred").start()
    return adopted


def _recheck_deferred(held: list[tuple[str, str, str]]) -> None:
    """The jobs another container held at boot, looked at again until each is taken on or settled."""
    for _ in range(DEFER_RECHECKS):
        if not held:
            return
        _sleep(DEFER_RECHECK_SECONDS)
        still = []
        for prefix, job, fid in held:
            try:
                doc, _ = _read(f"{fill_root(prefix, job, fid)}/fill.json")
                if doc and _resume(prefix, job, fid, doc) == "held":
                    still.append((prefix, job, fid))
            except Exception as e:  # noqa: BLE001 — looked at again next round
                print(f"[rig-fill] could not look at {fid} again ({e})", flush=True)
                still.append((prefix, job, fid))
        held = still
