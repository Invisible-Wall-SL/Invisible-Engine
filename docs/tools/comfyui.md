# ComfyUI

A cloud ComfyUI running on a RunPod GPU, for building and testing image-generation
networks. It's the third-party [ComfyUI](https://github.com/comfyanonymous/ComfyUI)
node editor — this guide documents how it fits our pipeline: you do the GPU-heavy
R&D here, then export the network as an **Atlas Maker blueprint** the whole team can
generate with.

## What it is

A launcher **control panel** for a **fleet** of interactive ComfyUI pods hosted on
RunPod GPUs. Use it when a generation network is too heavy for your own machine (a
laptop that OOMs on SDXL/FLUX) — the canvas runs on a pod's GPU, not yours. The panel
lists every pod in the fleet, each on its own row with a live status badge and its own
Start / Open / Stop controls, so you can start whichever card has a free GPU. Once a
network works, you export it and publish it as a blueprint in the
[Invisible Atlas Maker](atlas-maker.md), which turns "a graph one person tuned once"
into a repeatable pipeline step everyone can run over a manifest.

**Why a fleet, not one pod?** A stopped pod does not reserve its GPU, so on a scarce
card (e.g. an RTX PRO Blackwell) a Start can fail with "not enough free GPUs" when you
come back to resume it. Keeping several pods on different GPU cards means you can just
start the next one instead of waiting for a specific GPU to free up.

- **Where it runs:** `/comfyui` in the launcher — a full-page panel (behind auth,
  never an iframe) that renders the shared tool bar. The pods themselves are external:
  a pod's **Open ComfyUI ↗** opens it in a **new tab** at its RunPod proxy URL, which
  is **derived from the pod id** (`https://<podId>-8188.proxy.runpod.net`). The
  launcher deliberately does **not** auto-redirect — the pods are on-demand and may be
  stopped, so the panel frames each one with live status + Start/Stop controls instead
  of dumping you on a RunPod error page.
- **Access:** the `admin`, `developer` and `artist` roles by default; admins can grant or
  revoke it per role or per user in the admin panel.

The panel has two shapes depending on how the launcher is configured:

- **Not configured** — no fleet and no RunPod key: a "no R&D pods are configured yet"
  state that tells you to set `RUNPOD_API_KEY` and add pods in the admin panel (a
  legacy single `RUNPOD_POD_ID` still works too). Nothing to start.
- **Fleet control panel** — `RUNPOD_API_KEY` set and at least one pod configured: the
  list of pods with per-pod Start / Open / Stop, described below. This is the normal
  setup.

## How to use it

1. Open the **ComfyUI** card in the launcher (or go to `/comfyui`). The panel probes
   every pod's live status concurrently and re-polls every few seconds. Each pod shows
   up as a row with its **label** (e.g. "RTX 4090") and a status badge:
   - **running** (green) → an **Open ComfyUI ↗** button and a **Stop** button.
   - **starting** (amber, "Warming up ~2 min…") → a **Cancel** button; the row switches
     itself to **running** as soon as that pod's ComfyUI answers.
   - **stopped** (grey) → a **Start** button, and a second badge saying whether that card
     can be rented right now — **GPU available** (grey), **GPU stock low** (amber) or **no
     GPUs free** (orange) — mirroring what RunPod's own console shows for that card in your
     region. Hover it for the data centre the answer covers. It is a *hint*:
     stock moves between the reading and your click, so a Start can still come back "not
     enough free GPUs" — but a card reading **no GPUs free** is one to skip.

     **No badge means RunPod would not say**, and the row then looks exactly as it did
     before the feature existed. If that is because RunPod refused the question, a short
     orange line under the fleet quotes its answer, so a missing badge is never a silent
     one. (An early version showed RunPod's *pricing* stock word on every card and read
     "low" on all of them in a region where most were not rentable — a vague badge is
     worse than none, because it looks like an answer.)

   - **When RunPod can't say**, an orange chip names why instead of a status — hover it for
     the full sentence and what to do: **no API key**, **key refused** (the key was revoked
     or rotated), **rate limited** (the launcher waits as long as RunPod asks, then reads
     again), **RunPod error**, **RunPod unreachable**, **API changed** (RunPod renamed a
     field the launcher reads) or **pod not found** (that pod was deleted or migrated:
     **Re-link** or remove it in Admin → Settings). A pod that is gone, or a refused key,
     shows no **Start**, since it could only fail.

   Under the badge each row shows the card's **Cost/hr**, **VRAM** and **Processor**,
   read live from RunPod — so you pick by what the job needs (does the model fit? what
   does an hour cost?) rather than by the label alone. A figure RunPod doesn't report is
   left out rather than guessed; VRAM and the GPU name only appear once RunPod has
   assigned the pod a machine, so a pod that has never run in this launcher session can
   show price alone until its first Start.
2. Pick a card and click **Start**. This resumes that RunPod GPU; expect about
   **2 minutes** before ComfyUI is reachable. If RunPod has no GPU of that card free,
   the Start fails and the reason (e.g. "not enough free GPUs") shows **inline on that
   pod's row**, and its button becomes **Retry**. Rather than waiting, just **start a
   different pod** in the fleet — that is the whole point of keeping several.
3. Once a row reads **running**, click its **Open ComfyUI ↗** — the pod opens in a new
   tab, and that click takes a **one-hour lease** so idle auto-stop can't reclaim the
   pod while you work (see *Cost control*). **Build** your network on the ComfyUI
   canvas. This runs on the pod's GPU, so you can iterate on models and node graphs your
   own machine can't hold.
   - **Start only one pod at a time.** When the fleet's pods share a Network Volume
     (models + custom nodes), running two at once risks write conflicts on that volume.
     Stop the one you're done with before starting another.
4. **Export** the finished network: in ComfyUI, open **Settings → Save (API Format)**.
   That downloads the workflow as JSON in ComfyUI's API/prompt format — the shape the
   pipeline submits to ComfyUI. (This is *not* the editor's drag-and-drop save format;
   the Atlas Maker needs the API format.)
5. **Publish** it as a blueprint in the [Atlas Maker](atlas-maker.md): open
   **Blueprints → ＋ New blueprint**, upload the JSON, then bind the roles (point
   `positive`/`negative` prompt, `seed`, `width`/`height`, `style_ref`/`shape_ref`, and
   the `output` SaveImage node at their nodes in your graph) and declare any models the
   graph needs. See the blueprints design doc (`docs/design/invisible-blueprints.md`
   §3) for the authoring flow.
6. **When you're done, click Stop on that pod's row.** The GPU bills per second for as
   long as the pod runs, so stop it when you finish a session (see *Cost control*
   below).

   Each row also shows the **Image** it is deployed from — the build tag, or `latest (mutable)` for a pod deployed before this existed. Under the fleet, **Pod image** names the newest CI build and, for admins, offers **Rebuild image**: it runs the pod-image workflow on `main` (a cached rebuild is ~2 min, a full one ~30) and the line updates itself while it runs. When a stopped pod is behind the newest successful build, an **Update to `<sha>`** button appears on its row. That reads the pod, changes only its image, reads it back, and then tells you what changed — including that the ports and the `/workspace` volume were untouched. RunPod recreates the container, so anything hand-installed on that pod is lost; **models on the Network Volume are not**. A running pod refuses the change — stop it first.

   **Custom nodes** under that bar lists everything baked into the image, with each node's pin and the note explaining why it is there. Admins can **add** one: paste a GitHub repo URL, press **Resolve** — which shows the exact commit that would be pinned, with its subject and date — then **Add & commit**. That writes `services/atlas-comfy-pod/nodes.json` on `main`, attributed to you, and the commit triggers the image build by itself. **remove** does the same in reverse. Two entries are marked *vendored in the repo*: those are files, not list rows, and are changed in a PR.

   Each node also shows whether a live pod actually **loaded** it — `loaded · N classes` in green, `not seen` in amber, or `frontend only` for the one pack that registers no node classes. That is the check the build itself cannot make: a node can install perfectly and still register nothing, which is how a node pinned behind our ComfyUI version fails. If the pod the list was read from is on an older build, a line above the list says so — anything added since will read "not seen" for a reason that has nothing to do with the node.

   Each node is also marked **prod** or **R&D only**. "prod" means it is baked into the serverless worker as well — the Atlas Maker's generation path — so a blueprint can use it. **R&D only** means a blueprint using that node will *not* run in the Atlas Maker. Admins can **promote** or **demote**; promoting rebuilds the prod image, so do it once a pod off the R&D image has rendered clean with the node, not before.

   If the pod has loaded a pack that is **not in the image**, the section names it. That is either a node being tried on the Network Volume — the supported way to try one without a rebuild, see the pod README — or one ComfyUI-Manager installed into the container, which will vanish the next time RunPod recreates it. Either way a fresh pod does not have it, so bake the keepers with **Add**.

Once published, the blueprint appears in the Atlas Maker's pipeline selector alongside
the built-in SDXL/FLUX/gpt_image pipelines, and any region can generate through it.

### What's installed (models + custom nodes)

Under the pod list there's a collapsible **What's installed** panel that answers "is
that checkpoint/LoRA/node actually up there?" without opening ComfyUI. It is read
**live from a pod** — never from a list someone maintains by hand — and it separates
the two things people conflate:

- **Models** — the contents of the shared **Network Volume**, grouped by folder
  (`checkpoints`, `loras`, `vae`, …). Click a folder to see the filenames. Every pod
  mounts the same volume, so this list is the same whichever pod answered, and a model
  you drop on the volume stays there when a pod stops.
- **Custom node packs** — what the answering pod's ComfyUI actually loaded, with how
  many nodes each pack registers. **These live in the pod's container image, not on the
  volume**: a pack you install with ComfyUI-Manager is written into the running
  container and **disappears the next time RunPod recreates the pod** (which happens on
  resume). To keep a pack, an admin bakes it into the pod image with **Custom nodes →
  Add & commit** (above). When the pod can tell which packs are not on the volume, those
  carry a **container** badge — lost on the next recreate.

The panel reads once when the page loads and again when you press **Refresh** (press it
right after installing something — the server caches the answer for a minute). It never
starts or stops a pod.

**It needs a running pod.** The panel reads the volume through whichever pod answers, so
with the whole fleet stopped it lists nothing and tells you to start one. That is
deliberate: it *could* keep answering via an always-on **volume pod** (a cheap CPU pod on
the same Network Volume), but that is a fixed monthly cost for this one convenience, so
we don't run one. See *Managing the fleet* below.

#### Volume models (admins)

For an admin, once the launcher has a RunPod **S3 API key** (`RUNPOD_S3_*`, see
`docs/INFRA.md`), the **Models** half of the panel reads the Network Volume directly
through RunPod's S3 API — **no pod needs to be running** — and replaces the pod-read list:

- Each folder shows its file count and size, biggest first. The header shows the used
  total, the volume's provisioned size and what RunPod bills for it each month. The ⓘ
  explains the catch: a Network Volume is billed on its **provisioned** size and can
  never be shrunk. Deleting frees room, so the volume doesn't need to grow for new
  models, but the bill only drops once the weights move to a new, smaller volume (the
  tooltip says what one sized to the current models would cost).
- Each file shows its size and badges:
  - **used by N** — the Atlas Maker / Flipbook blueprints that name it; hover for the
    list.
  - **keep** — someone marked it to stay, with a note. The Wan Animate-2 trial's
    weights start out kept.
  - **R2** — also in the shared model mirror, so desktops can Sync it.
  - **volume only** — not in the mirror, so deleting it loses it.
- **Delete** (the bin) asks once and offers *Also delete the R2 mirror copy*. Leave that
  unticked and the file stays in R2: it is marked as removed from the volume (so
  `pull-models.py` does not put it back) and you can copy it back later.
- A file a blueprint uses, or one marked **keep**, gets a **second** confirmation. It
  names those blueprints, and you type the file name to go ahead. The server re-checks
  both, and it refuses a delete while the serverless endpoint has renders queued or
  running, while a pod is running — or when it can't tell either one.
- If the launcher has no `RUNPOD_ENDPOINT_ID`, it can't see renders at all: the delete
  dialog warns you and asks you to tick that no render is running before it deletes.
- **In the R2 mirror, not on the volume** lists mirror files the volume lacks, each
  with **copy to volume**.
- **Add a model** — pick a folder and a file name, then either:
  - **From this computer**: the file uploads in parts into the R2 mirror, then the
    launcher copies it onto the volume;
  - **From a URL**: a public `https://` link, e.g. Hugging Face `…/resolve/main/…`, is
    copied straight onto the volume, with an optional mirror copy. Private and
    internal addresses are refused, and a transfer stops if it would outgrow the
    volume's free space (80 GB at most) or the source goes quiet for two minutes.

  **Transfers** shows progress, and each transfer can be cancelled. One transfer runs at
  a time.
- **Re-read the volume** reads it again. A big volume takes a while, because RunPod
  works out a checksum for each file it hasn't seen; the last reading stays on screen
  meanwhile.

### Managing the fleet (admins)

The fleet is managed in the launcher's admin panel, not on this page: **Admin panel →
Settings → "ComfyUI R&D pod fleet"**. There an admin can:

- **Add / remove pods** — each pod is a **pod id** (the RunPod pod id) plus a **label**
  (e.g. "RTX 4090"). The ComfyUI URL is derived from the id automatically, so there's
  no per-pod URL to enter. "Save fleet" persists the list; a live status badge next to
  each row reflects the last probe, and names why when RunPod can't say (hover it). The fleet is stored in the launcher's settings
  (`app_settings` key `runpodPods`); a legacy single `RUNPOD_POD_ID` env still shows up
  as a synthesized "Default" pod when the list is empty.
- **Migrate a pod** that will not start ("not enough free GPUs") — the arrow icon on a
  saved, **stopped** row. It makes a new pod with the same image, GPU type, ports, env and
  Network Volume on a machine with a free GPU, moves the fleet entry (same label, same place)
  to the new pod id, and deletes the old pod. Everything on the volume (`/workspace`: models,
  custom nodes) is kept; anything installed only inside the old pod's container is not. The
  new pod starts running, and idle auto-stop stops it later as usual. If the card is sold out
  in the volume's data centre too, nothing changes and the message says so.
- **Re-link a pod** that was migrated in the RunPod console — the link icon on a saved row.
  It lists the account's pods that are not already in the fleet (a pod with the same name is
  offered first). Pick one to point the entry at it. Re-link creates and deletes no pod; if
  the old pod still exists, delete it in the RunPod console.
- **Configure idle auto-stop** — the enable toggle + idle minutes (default 20) for the
  watchdog described below.

The optional **volume pod** that keeps *What's installed* answering while the GPU fleet
is stopped is set in the launcher environment, not the admin UI: `COMFY_VOLUME_POD_ID`
(a RunPod pod id — its ComfyUI URL is derived like any other pod) or `COMFY_VOLUME_URL`
(an explicit base URL). Point it at an always-on CPU pod that mounts the same Network
Volume and runs ComfyUI in CPU mode; it only ever has to answer HTTP, never generate.
Leave both empty and the panel falls back to any running GPU pod. **Both are empty by
choice** — an always-on pod bills every hour of the month whether anyone opens the panel
or not — so don't treat this as a setup step left undone.

### Cost control (please read)

The RunPod GPU **bills per second only while a pod is running** — starting one costs
money until it stops. Two things keep that in check:

- **Stop** — the button on each running pod's row. **Closing the browser tab does NOT
  stop the pod** (it keeps running, and billing, in the background). Stopping is an
  explicit action.
- **Idle auto-stop** — a launcher watchdog stops an idle pod automatically after a set
  number of minutes. It is deliberately reluctant, because reclaiming a GPU drops your
  ComfyUI session; a pod is stopped only when none of these holds it:
  - **You opened ComfyUI.** Clicking **Open ComfyUI ↗** takes a **one-hour session
    lease** on the fleet, and the panel then reads "Held for another N min while you
    work". This covers the long stretch where you're *building* a network — real work
    that leaves the render queue empty and would otherwise look idle. **Re-open ComfyUI
    (or press Open again) to extend it** if a session runs past the hour.
  - **A render is running or queued**, or ComfyUI can't be reached at all. An
    unreachable ComfyUI counts as busy, never as idle — it goes quiet while loading a
    checkpoint or decoding, exactly when the pod is working hardest.
  - **The idle window hasn't fully elapsed**, confirmed several times in a row. One
    unlucky reading can never reclaim a pod.

  When idle auto-stop is on, the panel shows what's holding the pod and for how long.
  This is configured by an **admin** under **Admin panel → Settings → "ComfyUI R&D pod
  fleet" → Enable idle auto-stop + Idle minutes** (default 20). It's a safety net, not a
  substitute for pressing **Stop** — and note the lease is fleet-wide, so it holds
  whichever pod is running (you should only run one at a time anyway).

### The one caveat that bites

**Any custom node or model your R&D network relies on must also exist on the shared
pipeline generation backend, or the blueprint won't run in the Atlas Maker.** The
R&D pod and the pipeline backend are separate environments:

- **Custom nodes** are baked into the pipeline's serverless worker image (cloned from
  their GitHub repos at build time) — a brand-new node needs a worker rebuild before a
  blueprint that uses it will run. Nodes that are rare/experimental won't be there
  until someone adds them.
- **Models** live on the pipeline's Network Volume (mirrored to R2) — a checkpoint or
  LoRA only reachable on the R&D pod isn't automatically available to the Atlas Maker.

So before you rely on a fresh node or model in a blueprint, check with the team that
it's on the shared backend (see `docs/design/comfyui-serverless.md` for how the worker
image and model volume are provisioned). If it isn't, the blueprint's generate step
fails with a missing-node/model error rather than producing art.

## Known limitations / TODOs

- **Start needs a free GPU, and there's no auto-fallback.** Start resumes a specific
  pod; if RunPod has no GPU of that card available, Start fails ("not enough free
  GPUs") and you must manually **start a different pod** in the fleet — the panel does
  not pick a free card for you. A stopped pod does not reserve its GPU, so scarce cards
  (e.g. Blackwell) can be unresumable until one frees up.
- **One pod at a time on a shared volume.** When fleet pods share a Network Volume
  there's no lock preventing two from running at once; the guardrail is procedural —
  stop one before starting another to avoid write conflicts on the shared models/nodes.
- **ComfyUI must auto-start on the pod.** The launcher can only resume a pod, not SSH
  in; the pod's container start command has to launch ComfyUI itself. If that's not set
  up, Start boots the GPU but the row stays "starting" forever because ComfyUI never
  answers. See the pod setup in `docs/INFRA.md` ("ComfyUI R&D pod").
- **Only admins manage models, and only with the S3 key set.** Without `RUNPOD_S3_*`
  (or for non-admins) *What's installed* falls back to the read-only list from a running
  pod. A gated Hugging Face model can't be added by URL: download it, then add it from
  your computer. A launcher redeploy kills a running transfer; its parts are left as an
  *unfinished upload*, which you can clear from the panel.
- **"Which packs are permanent?" is only answered when the pod can tell us.** Without a
  reporting route on the pod, *What's installed* lists the packs ComfyUI loaded but
  cannot mark which are container-only, so no **container** badge appears.
- **Blueprint round-trip is owner-verify-owed.** The Atlas Maker blueprint pipeline is
  code-complete but a full live generate through a published blueprint is still owed
  (see `docs/design/invisible-blueprints.md` §7). Treat a freshly published blueprint
  as unverified until it's generated a real region.
