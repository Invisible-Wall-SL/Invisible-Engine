"""Offline guard: the working session is one per USER, not one per project (no R2, no network).

    PYTHONPATH=".;../_shared" py test_user_sessions.py     (from services/sheet-tool)

The Sheet Maker autosaves the canvas so a refresh restores it. That session used
to be one object per project (`<C>/<P>/sheet_session.json`), written blind: a
second person opening the tool was shown the first one's unsaved canvas, and
their first edit replaced it. Pinned, through the real gate and handler:

  * Alice's session is what Alice gets back and Bob does not; Bob's edit and
    Bob's "clear" leave Alice's as it was. Whose it is comes from the signed
    session only — a uid in the body is ignored.
  * Each lands on its own key, `<C>/<P>/sheet_sessions/<uid>.json`, and nothing
    writes or deletes the old per-project key.
  * A project that still has the old per-project session: a user with no
    session of their own is shown it once; their first edit goes to their own
    key; clearing does not bring it back.
  * A rename and a delete of a sheet follow EVERY user's session that has it open.
  * With no gate (local dev) the session is the "default" one.

ASCII only in the labels (cp1252 consoles).
"""
from __future__ import annotations

import http.client
import json
import os
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

_STAGING = tempfile.mkdtemp(prefix="sheet-user-sessions-")
os.environ["SHEET_STAGING"] = _STAGING
SIGNING = "sheet-user-sessions-signing-0123456789"
os.environ["SHEET_TOOL_SIGNING_SECRET"] = SIGNING
os.environ.pop("R2_BUCKET", None)

import sheet_server as s  # noqa: E402
from iw_common import launch  # noqa: E402
from iw_common.testkit import Suite  # noqa: E402

t = Suite()
ROOT = Path(_STAGING) / "acme" / "slots_one"
PREFIX = "acme/slots_one"
LEGACY = ROOT / "sheet_session.json"

# Every key the server mirrored to, or deleted from, R2.
PUSHED: list[str] = []
DELETED: list[str] = []


def _push(path: Path, key: str) -> bool:
    PUSHED.append(key)
    return True


def _delete(key: str) -> None:
    DELETED.append(key)


def launch_token(uid: str, name: str) -> str:
    now = int(time.time())
    return launch.sign(SIGNING, {
        "v": 1, "typ": "launch", "aud": "sheet", "sub": f"{name.lower()}@test", "uid": uid,
        "name": name, "role": "artist", "client": "acme", "project": "slots_one", "caps": [],
        "iat": now, "exp": now + 120})


def _conn(port: int) -> http.client.HTTPConnection:
    return http.client.HTTPConnection("127.0.0.1", port, timeout=30)


def sign_in(port: int, uid: str, name: str) -> str:
    c = _conn(port)
    c.request("GET", f"/?iw_launch={launch_token(uid, name)}")
    r = c.getresponse()
    r.read()
    cookies = r.msg.get_all("Set-Cookie") or []
    c.close()
    return next((x.split(";", 1)[0] for x in cookies if x.startswith("iw_sheet_session=")), "")


def autosave(port: int, cookie: str, body: dict) -> dict:
    c = _conn(port)
    c.request("POST", "/api/session", body=json.dumps(body),
              headers={"Cookie": cookie, "Content-Type": "application/json"})
    r = c.getresponse()
    out = json.loads(r.read())
    c.close()
    return out


def restored(port: int, cookie: str) -> str | None:
    """The sheet name of the session `/api/state` hands this caller, or None."""
    c = _conn(port)
    c.request("GET", "/api/state", headers={"Cookie": cookie})
    r = c.getresponse()
    sess = json.loads(r.read()).get("session")
    c.close()
    return sess["sheet"] if sess else None


def canvas(sheet: str) -> dict:
    return {"sheet": sheet, "display_name": sheet, "active_sheet": sheet, "regions": [],
            "loaded": {"name": sheet, "etag": '"v1"', "is_project": True}}


def stored(uid: str) -> dict | None:
    p = ROOT / "sheet_sessions" / f"{uid}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def test_one_session_per_user() -> None:
    srv = ThreadingHTTPServer(("127.0.0.1", 0), s.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    try:
        alice = sign_in(port, "u-alice", "Alice")
        bob = sign_in(port, "u-bob", "Bob")
        t.check("both launches open a session", bool(alice) and bool(bob), True)

        autosave(port, alice, canvas("coins"))
        t.check("Alice is handed her canvas back", restored(port, alice), "coins")
        t.check("Bob, opening the same project, is not shown it", restored(port, bob), None)

        autosave(port, bob, {**canvas("gems"), "uid": "u-alice"})
        t.check("Bob's edit is his own (a uid in the body is ignored)",
                (restored(port, bob), restored(port, alice)), ("gems", "coins"))
        t.check("each landed on its own key",
                sorted(set(PUSHED)), [f"{PREFIX}/sheet_sessions/u-alice.json",
                                      f"{PREFIX}/sheet_sessions/u-bob.json"])

        autosave(port, bob, {"clear": True})
        t.check("Bob clearing his canvas leaves Alice's",
                (restored(port, bob), restored(port, alice)), (None, "coins"))
        t.check("...and drops only his mirror", DELETED,
                [f"{PREFIX}/sheet_sessions/u-bob.json"])
        t.check("the per-project key is never written", LEGACY.exists(), False)

        # A sheet two people have open is renamed, then deleted, by a third.
        autosave(port, bob, canvas("coins"))
        s.project_paths.set_context("acme", "slots_one")
        s.set_request_identity(None)
        s._patch_session_for_rename("coins", "coins2", '"v2"', '"v1"')
        t.check("a rename follows every session on that sheet",
                (restored(port, alice), restored(port, bob)), ("coins2", "coins2"))
        t.check("...with the moved version",
                (stored("u-alice")["loaded"], stored("u-bob")["loaded"]["etag"]),
                ({"name": "coins2", "etag": '"v2"', "is_project": True}, '"v2"'))
        autosave(port, bob, canvas("gems"))
        s._clear_session_if_sheet("coins2")
        t.check("a delete clears the sessions on that sheet and no other",
                (restored(port, alice), restored(port, bob)), (None, "gems"))
    finally:
        srv.shutdown()


def test_the_old_per_project_session() -> None:
    srv = ThreadingHTTPServer(("127.0.0.1", 0), s.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    for p in (ROOT / "sheet_sessions").glob("*.json"):
        p.unlink()
    PUSHED.clear()
    DELETED.clear()
    LEGACY.write_text(json.dumps({"version": 1, **canvas("legacy")}), encoding="utf-8")
    before = LEGACY.read_bytes()
    try:
        carol = sign_in(port, "u-carol", "Carol")
        dave = sign_in(port, "u-dave", "Dave")
        t.check("a user with no session of their own is shown the old one",
                restored(port, carol), "legacy")
        t.check("...and reading it writes nothing", (PUSHED, stored("u-carol")), ([], None))

        autosave(port, carol, canvas("mine"))
        t.check("their first edit goes to their own key",
                (restored(port, carol), PUSHED), ("mine", [f"{PREFIX}/sheet_sessions/u-carol.json"]))
        t.check("...which nobody else is shown", restored(port, dave), "legacy")

        autosave(port, carol, {"clear": True})
        t.check("clearing does not bring the old canvas back", restored(port, carol), None)
        autosave(port, dave, {"clear": True})
        t.check("...nor for a user who never edited", restored(port, dave), None)

        autosave(port, dave, canvas("legacy"))
        s.project_paths.set_context("acme", "slots_one")
        s._clear_session_if_sheet("legacy")
        t.check("a deleted sheet's session does not fall back to it either",
                restored(port, dave), None)
        t.check("the old key is never written or deleted",
                (LEGACY.read_bytes() == before,
                 [k for k in PUSHED + DELETED if k.endswith("/sheet_session.json")]),
                (True, []))
    finally:
        srv.shutdown()
        LEGACY.unlink()


def test_no_gate_is_the_default_user() -> None:
    s.project_paths.set_context("acme", "slots_one")
    s.set_request_identity(None)
    t.check("no identity", s._session_path(), ROOT / "sheet_sessions" / "default.json")
    s.set_request_identity(launch.Identity(via="open"))
    t.check("an open (local dev) identity",
            s._session_path(), ROOT / "sheet_sessions" / "default.json")
    s.set_request_identity(launch.Identity(via="token", uid="../../etc/passwd"))
    t.check("a uid cannot leave the sessions folder",
            s._session_path().parent, ROOT / "sheet_sessions")
    s.set_request_identity(None)


def test_hydrate_pulls_both() -> None:
    pulled: list[str] = []
    real = s.project_paths.storage.pull_prefix
    s.project_paths.storage.pull_prefix = lambda prefix, *a, **k: pulled.append(prefix)
    try:
        s.project_paths.hydrate("acme", "other", ROOT.parent / "other", force=True)
    finally:
        s.project_paths.storage.pull_prefix = real
    t.check("a cold container pulls every user's session",
            "acme/other/sheet_sessions/" in pulled, True)
    t.check("...and the old one it may still fall back to",
            "acme/other/sheet_session.json" in pulled, True)


def main() -> None:
    real = (s.storage.push_file, s.storage.delete)
    s.storage.push_file, s.storage.delete = _push, _delete
    try:
        t.run(test_one_session_per_user, test_the_old_per_project_session,
              test_no_gate_is_the_default_user, test_hydrate_pulls_both)
    finally:
        s.storage.push_file, s.storage.delete = real
    t.exit()


if __name__ == "__main__":
    main()
