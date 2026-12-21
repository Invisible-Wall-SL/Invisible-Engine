"""Blueprint publish and rescan never replace a manifest they did not read.

Run:  py test_blueprint_conditional_write.py   (from services/atlas-tool, PYTHONPATH=../_shared)

The shared library (`_shared/blueprints/<id>/`) is written by every container and
every publisher. `_uploadblueprint` and `_rescanblueprintmodels` decided "is this id
taken" and "what am I replacing" from the STAGING mirror, which is only as fresh as
this container's last hydrate, and then wrote R2 with no precondition (permissions
audit 2026-12-18, C5). So a blueprint somebody else had just published was replaced
unseen, and a rescan put an older manifest back over a re-publish.

Both now read `blueprint.json` from the bucket and pin the write to it: create-only
for a new id, `if_match` for an overwrite or a rescan. No R2 here: `storage` is
replaced with a fake that has R2's precondition semantics.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile

_STAGING = tempfile.mkdtemp(prefix="bp-cas-")
os.environ["ATLAS_STAGING"] = _STAGING

import blueprints  # noqa: E402
import storage  # noqa: E402
import ui_server as u  # noqa: E402

PASSED: list[str] = []
FAILED: list[str] = []
PFX = blueprints.SHARED_BLUEPRINTS_PREFIX


def check(label: str, got, want) -> None:
    ok = got == want
    print(f"{'ok  ' if ok else 'FAIL'} {label}"
          + ("" if ok else f"\n     got  {got!r}\n     want {want!r}"))
    (PASSED if ok else FAILED).append(label)


class FakeR2:
    """iw_common.storage with R2's precondition semantics."""

    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.n = 0
        self.puts: list[tuple[str, dict]] = []
        self.before_put = None
        self.unreadable = False

    def get_with_etag(self, key):
        if self.unreadable:
            raise storage.ObjectUnreadable(key)
        return self.objects.get(key)

    def get_strict(self, key):
        got = self.get_with_etag(key)
        return got[0] if got else None

    def get(self, key):
        got = self.objects.get(key)
        return got[0] if got else None

    def put(self, key, body, content_type=None, *, if_match=None, if_none_match=None):
        hook, self.before_put = self.before_put, None
        if hook:
            hook()
        have = self.objects.get(key)
        if if_none_match == "*" and have is not None:
            raise storage.Conflict(key)
        if if_match and (have is None or have[1] != if_match):
            raise storage.Conflict(key)
        self.n += 1
        etag = f'"e{self.n}"'
        self.objects[key] = (bytes(body), etag)
        self.puts.append((key, {"if_match": if_match, "if_none_match": if_none_match}))
        return etag

    def delete(self, key):
        self.objects.pop(key, None)

    def list_keys(self, prefix, complete=True):
        return [{"key": k, "size": len(v[0]), "mtime": 0}
                for k, v in sorted(self.objects.items()) if k.startswith(prefix)]


R2 = FakeR2()
for _name in ("get_with_etag", "get_strict", "get", "put", "delete", "list_keys"):
    setattr(storage, _name, getattr(R2, _name))
storage.pull_prefix = lambda *a, **k: 0  # the mirror only moves when a test moves it


def graph(ckpt: str) -> dict:
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": "in.png"}},
        "2": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}},
        "3": {"class_type": "SaveImage", "inputs": {"images": ["1", 0], "filename_prefix": "IW"}},
    }


BINDINGS = {"output": {"node": "3"}, "style_ref": {"node": "1", "field": "image"}}


class Publisher:
    can_publish = True
    _identity = None

    def __init__(self, author: str) -> None:
        self.author = author

    def _publish_author(self) -> str:
        return self.author

    def _reset_card_on_republish(self, bp_id: str, what: str = "re-published") -> str:
        return ""


def upload(author: str, name: str, ckpt: str, overwrite: bool) -> str:
    return u.Handler._uploadblueprint(Publisher(author), {
        "name": name, "description": "", "kind": "image", "base": "sdxl",
        "workflow_text": json.dumps(graph(ckpt)), "bindings": BINDINGS,
        "params": [], "overwrite": overwrite, "use_for_atlas": False})


def rescan(bp_id: str) -> str:
    return u.Handler._rescanblueprintmodels(Publisher("rescanner"), {"id": bp_id})


def key(bp_id: str, name: str = "blueprint.json") -> str:
    return f"{PFX}/{bp_id}/{name}"


def in_bucket(bp_id: str, name: str = "blueprint.json") -> dict | None:
    got = R2.objects.get(key(bp_id, name))
    return json.loads(got[0]) if got else None


def in_staging(bp_id: str, name: str = "blueprint.json") -> dict | None:
    f = blueprints.BLUEPRINTS_STAGING / bp_id / name
    return json.loads(f.read_text(encoding="utf-8")) if f.is_file() else None


def someone_else_publishes(bp_id: str, ckpt: str, author: str = "other",
                           models: list | None = None) -> None:
    """Another container writes the bucket; this container's mirror does not move."""
    man = {"version": 1, "id": bp_id, "name": bp_id, "author": author, "base": "sdxl",
           "kind": "image", "bindings": BINDINGS, "params": [], "models": models or []}
    for name, doc in (("blueprint.json", man), ("workflow.json", graph(ckpt))):
        R2.n += 1
        R2.objects[key(bp_id, name)] = (json.dumps(doc, indent=2).encode("utf-8"),
                                        f'"o{R2.n}"')


def reset() -> None:
    R2.objects.clear()
    R2.puts.clear()
    R2.before_put = None
    R2.unreadable = False
    shutil.rmtree(blueprints.BLUEPRINTS_STAGING, ignore_errors=True)
    blueprints.BLUEPRINTS_STAGING.mkdir(parents=True, exist_ok=True)


def pins(bp_id: str) -> list[tuple[str, dict]]:
    """The writes under one blueprint id (a hydrate also seeds the bundled ones)."""
    return [(k.rsplit("/", 1)[1], {a: b for a, b in p.items() if b})
            for k, p in R2.puts if k.startswith(f"{PFX}/{bp_id}/")]


def test_publish() -> None:
    print("\n-- a new id is create-only")
    reset()
    msg = upload("ana", "Fresh", "a.safetensors", overwrite=False)
    check("published", msg.startswith("✓ Published"), True)
    check("the manifest is written first, create-only, then the graph",
          pins("fresh"), [("blueprint.json", {"if_none_match": "*"}), ("workflow.json", {})])
    check("and it is mirrored", in_staging("fresh")["author"], "ana")

    print("\n-- the bucket decides whether the id is taken, not the mirror")
    reset()
    someone_else_publishes("taken", "theirs.safetensors")
    msg = upload("ana", "Taken", "a.safetensors", overwrite=False)
    check("an id only the bucket knows is refused",
          (msg.startswith("⚠"), "already exists" in msg), (True, True))
    check("nothing was written", (pins("taken"), in_bucket("taken")["author"]), ([], "other"))

    print("\n-- two people publish one new id: the second writes nothing")
    reset()
    R2.before_put = lambda: someone_else_publishes("race", "theirs.safetensors")
    msg = upload("ana", "Race", "a.safetensors", overwrite=False)
    check("the loser is told it exists (the page offers the overwrite)",
          (msg.startswith("⚠"), "already exists" in msg), (True, True))
    check("the winner's manifest stands", in_bucket("race")["author"], "other")
    check("the winner's graph stands",
          in_bucket("race", "workflow.json")["2"]["inputs"]["ckpt_name"], "theirs.safetensors")
    check("the loser left nothing in the mirror", in_staging("race"), None)

    print("\n-- an overwrite replaces exactly the version it read")
    reset()
    someone_else_publishes("shared", "v1.safetensors")
    etag = R2.objects[key("shared")][1]
    msg = upload("ana", "Shared", "a.safetensors", overwrite=True)
    check("updated", msg.startswith("✓ Updated"), True)
    check("pinned to the etag it read",
          pins("shared"), [("blueprint.json", {"if_match": etag}), ("workflow.json", {})])
    check("ana's manifest is stored", in_bucket("shared")["author"], "ana")

    print("\n-- an overwrite that lost the race writes nothing")
    reset()
    someone_else_publishes("shared", "v1.safetensors")
    R2.before_put = lambda: someone_else_publishes("shared", "v2.safetensors", author="ben")
    msg = upload("ana", "Shared", "a.safetensors", overwrite=True)
    check("refused", (msg.startswith("✖"), "changed by someone else" in msg), (True, True))
    check("ben's manifest stands", in_bucket("shared")["author"], "ben")
    check("ben's graph stands",
          in_bucket("shared", "workflow.json")["2"]["inputs"]["ckpt_name"], "v2.safetensors")
    check("the mirror was not touched", in_staging("shared"), None)

    print("\n-- provenance comes from the manifest being replaced, not a stale mirror")
    reset()
    someone_else_publishes("prov", "a.safetensors", models=[
        {"filename": "a.safetensors", "save_path": "checkpoints", "field": "ckpt_name",
         "url": "https://example.com/a.safetensors"}])
    msg = upload("ana", "Prov", "a.safetensors", overwrite=True)
    check("updated", msg.startswith("✓"), True)
    check("the url a person added in the bucket survives",
          [m.get("url") for m in in_bucket("prov")["models"]],
          ["https://example.com/a.safetensors"])

    print("\n-- a bucket that cannot be read is not an empty bucket")
    reset()
    someone_else_publishes("dark", "theirs.safetensors")
    R2.unreadable = True
    msg = upload("ana", "Dark", "a.safetensors", overwrite=True)
    check("refused, nothing written",
          (msg.startswith("✖"), pins("dark"), in_bucket("dark")["author"]), (True, [], "other"))


def test_rescan() -> None:
    print("\n-- a rescan is pinned to the manifest it read")
    reset()
    someone_else_publishes("scan", "a.safetensors")
    etag = R2.objects[key("scan")][1]
    msg = rescan("scan")
    check("rescanned", msg.startswith("✓ Rescanned"), True)
    check("one conditional write of the manifest",
          pins("scan"), [("blueprint.json", {"if_match": etag})])
    check("models derived from the bucket's graph",
          [m["filename"] for m in in_bucket("scan")["models"]], ["a.safetensors"])
    check("nothing but models changed", in_bucket("scan")["author"], "other")
    check("the mirror now holds the manifest and its graph",
          (in_staging("scan") == in_bucket("scan"),
           in_staging("scan", "workflow.json") == in_bucket("scan", "workflow.json")),
          (True, True))

    print("\n-- a second rescan writes nothing")
    R2.puts.clear()
    msg = rescan("scan")
    check("already up to date", ("already up to date" in msg, pins("scan")), (True, []))

    print("\n-- a rescan never puts an older manifest back over a re-publish")
    reset()
    someone_else_publishes("scan", "a.safetensors")
    R2.before_put = lambda: someone_else_publishes("scan", "b.safetensors", author="ben")
    msg = rescan("scan")
    check("refused", (msg.startswith("✖"), "changed by someone else" in msg), (True, True))
    check("ben's re-publish stands",
          (in_bucket("scan")["author"], in_bucket("scan")["models"]), ("ben", []))
    check("the mirror was not touched", in_staging("scan"), None)

    print("\n-- a rescan reads the bucket's graph when the mirror lags")
    reset()
    upload("ana", "Lag", "old.safetensors", overwrite=False)
    someone_else_publishes("lag", "new.safetensors", author="ben")
    check("the mirror still holds the old graph",
          in_staging("lag", "workflow.json")["2"]["inputs"]["ckpt_name"], "old.safetensors")
    msg = rescan("lag")
    check("rescanned", msg.startswith("✓ Rescanned"), True)
    check("models are those of the bucket's graph",
          [m["filename"] for m in in_bucket("lag")["models"]], ["new.safetensors"])
    check("on ben's manifest", in_bucket("lag")["author"], "ben")

    print("\n-- a blueprint deleted from the bucket is not resurrected from the mirror")
    reset()
    upload("ana", "Gone", "a.safetensors", overwrite=False)
    R2.objects.clear()
    R2.puts.clear()
    msg = rescan("gone")
    check("reported missing, nothing written",
          (msg.startswith("⚠"), pins("gone"), in_bucket("gone")), (True, [], None))

    print("\n-- a bucket that cannot be read is not an empty bucket")
    reset()
    someone_else_publishes("dark", "a.safetensors")
    R2.unreadable = True
    msg = rescan("dark")
    check("refused, nothing written", (msg.startswith("✖"), pins("dark")), (True, []))


def main() -> int:
    test_publish()
    test_rescan()
    print(f"\n{len(PASSED)} passed, {len(FAILED)} failed")
    if FAILED:
        print("FAILED: " + ", ".join(FAILED))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
