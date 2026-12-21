"""Offline guard for the R2 soft lease both Python tools share (iw_common/lease.py).

Run:  PYTHONPATH=. py test_iw_lease.py     (from services/_shared)

The module's callers pin its happy paths (atlas-tool `test_video_runner.py`,
`test_still_jobs.py`; sheet-tool `test_presence.py`). This pins the internals the
2026-12-21 lease audit read (docs/reports/2026-12-21-lease-internals.md), over a
bucket with R2's precondition semantics:

  * the claim is conditional: create-only when nothing is there, compare-and-swap
    when replacing what was read, so of two claimants racing one read exactly one
    wins, and a renewal never lands over a takeover it did not see;
  * a write that loses its compare-and-swap to THIS holder's own other thread is
    still a held lease (L1); to anybody else, or to a release, it is not;
  * a row whose timestamps are not numbers is an expired row, never an exception
    (L2): `acquire`, `heartbeat`, `held_by` and the presence answer all survive it;
  * `held_by` and `is_takeable` agree at the millisecond a lease expires (L3);
  * release leaves a newer holder's row alone; takeover is unconditional;
  * the key, the timings and the record's fields are the TypeScript half's.

ASCII only in the labels (cp1252 consoles).
"""
from __future__ import annotations

import json
from collections.abc import Callable

from iw_common import lease, presence, storage
from iw_common.testkit import Suite

t = Suite()

KEY = lease.LeaseKey("flipbookVideo", "acme", "slots_one", "s1")
PATH = "acme/slots_one/_leases/flipbookVideo/s1.json"
A = lease.LeaseHolder("atlas-tool", "container-a")
B = lease.LeaseHolder("atlas-tool", "container-b")


class Bucket:
    """The three calls lease.py makes, with R2's precondition semantics. `before_put`
    runs once, after the caller's read and before its write lands: the race."""

    def __init__(self) -> None:
        self.o: dict[str, tuple[bytes, str]] = {}
        self.n = 0
        self.before_put: Callable[[], None] | None = None
        self.puts: list[dict] = []

    def get_with_etag(self, k):
        return self.o.get(k)

    def put(self, k, b, c=None, *, if_match=None, if_none_match=None):
        hook, self.before_put = self.before_put, None
        if hook:
            hook()
        self.puts.append({"if_match": if_match, "if_none_match": if_none_match})
        if if_none_match == "*" and k in self.o:
            raise storage.Conflict(k)
        if if_match and if_match != "*" and (k not in self.o or self.o[k][1] != if_match):
            raise storage.Conflict(k)
        self.n += 1
        self.o[k] = (bytes(b), f'"e{self.n}"')
        return self.o[k][1]

    def delete(self, k):
        self.o.pop(k, None)
        return True

    def row(self) -> dict | None:
        got = self.o.get(PATH)
        return json.loads(got[0]) if got else None

    def plant(self, row: object) -> None:
        self.n += 1
        self.o[PATH] = (json.dumps(row).encode(), f'"e{self.n}"')


def world() -> Bucket:
    b = Bucket()
    storage.get_with_etag, storage.put, storage.delete = b.get_with_etag, b.put, b.delete
    return b


def at(now_ms: int) -> None:
    lease._now_ms = lambda: now_ms


def test_the_claim_is_conditional() -> None:
    b = world()
    at(1_000)
    t.check("a free lease is taken", lease.acquire(KEY, A), True)
    t.check("...create-only", b.puts[-1], {"if_match": None, "if_none_match": "*"})
    t.check("the key is <client>/<project>/_leases/<tool>/<doc>.json", list(b.o), [PATH])
    t.check("the record carries the doc_leases columns", b.row(), {
        "toolId": "flipbookVideo", "clientKey": "acme", "projectKey": "slots_one",
        "docKey": "s1", "holderUserId": "atlas-tool", "holderSessionId": "container-a",
        "acquiredAt": 1_000, "heartbeatAt": 1_000, "expiresAt": 46_000})
    t.check("the timings are the TypeScript half's",
            (lease.LEASE_HEARTBEAT_MS, lease.LEASE_TTL_MS), (10_000, 45_000))

    etag = b.o[PATH][1]
    at(5_000)
    t.check("the holder renews", lease.heartbeat(KEY, A), True)
    t.check("...by compare-and-swap on the row it read",
            b.puts[-1], {"if_match": etag, "if_none_match": None})
    t.check("...keeping when it was first taken", b.row()["acquiredAt"], 1_000)
    t.check("another holder is refused while it is live", lease.acquire(KEY, B), False)
    t.check("...and its heartbeat says so", lease.heartbeat(KEY, B), False)
    t.check("...and nothing was written", b.row()["holderSessionId"], "container-a")

    b = world()
    at(1_000)
    b.before_put = lambda: lease.acquire(KEY, B)   # B claims between A's read and write
    t.check("of two claims racing one empty read, the later write loses",
            lease.acquire(KEY, A), False)
    t.check("...and the winner's row stands", b.row()["holderSessionId"], "container-b")


def test_a_takeover_is_not_renewed_over() -> None:
    b = world()
    at(1_000)
    lease.acquire(KEY, A)
    b.before_put = lambda: lease.takeover(KEY, B)  # B takes over under A's renewal
    t.check("a renewal that raced a takeover reports the lease lost",
            lease.heartbeat(KEY, A), False)
    t.check("...and leaves the new holder's row", b.row()["holderSessionId"], "container-b")
    t.check("the takeover itself is unconditional",
            b.puts[-2], {"if_match": None, "if_none_match": None})
    lease.release(KEY, A)
    t.check("a release from the old holder leaves the new holder's lease",
            b.row()["holderSessionId"], "container-b")
    lease.release(KEY, B)
    t.check("the holder's own release removes it", b.row(), None)

    b = world()
    at(1_000)
    lease.acquire(KEY, A)
    b.before_put = lambda: lease.release(KEY, A)   # our own release lands first
    t.check("a renewal that raced our own release does not resurrect the row",
            (lease.heartbeat(KEY, A), b.row()), (False, None))


def test_losing_the_swap_to_ourselves_is_still_holding() -> None:
    """L1. Stop is a takeover by the container's own holder (`video_runner.cancel`);
    landing between the dispatcher's read and its write it made the renewal answer
    "taken over", and a dispatcher with nothing in flight stood down for good."""
    b = world()
    at(1_000)
    lease.acquire(KEY, A)
    at(5_000)
    b.before_put = lambda: lease.takeover(KEY, A)
    t.check("a renewal that lost its swap to our own takeover still holds",
            lease.heartbeat(KEY, A), True)
    t.check("...and the row is ours", b.row()["holderSessionId"], "container-a")

    b = world()
    at(1_000)
    b.before_put = lambda: lease.acquire(KEY, A)   # two threads of one holder claim
    t.check("two claims by one holder both hold", lease.acquire(KEY, A), True)


def test_a_malformed_row_is_an_expired_one() -> None:
    """L2. The row is an object in the project's tree, writable by anything that
    writes there. A timestamp that is not a number raised out of `acquire`."""
    for label, bad in (("a string", "2026-12-21T10:00:00Z"), ("a list", [1]),
                       ("Infinity", float("inf")), ("a boolean", True)):
        b = world()
        at(50_000)
        b.plant({"holderUserId": "atlas-tool", "holderSessionId": "container-b",
                 "acquiredAt": bad, "expiresAt": bad})
        try:
            got = (lease.held_by(KEY), lease.heartbeat(KEY, A), lease.acquire(KEY, A))
        except Exception as e:  # noqa: BLE001 — the failure this pins
            got = f"raised {type(e).__name__}"
        t.check(f"expiresAt as {label}: nobody holds it and it is taken", got,
                (None, True, True))
        t.check(f"...by the caller ({label})", (b.row() or {}).get("holderSessionId"),
                "container-a")

    b = world()
    at(50_000)
    b.plant({"holderUserId": "atlas-tool", "holderSessionId": "container-a",
             "acquiredAt": "long ago", "expiresAt": 90_000})
    t.check("our own row with a bad acquiredAt is renewed", lease.acquire(KEY, A), True)
    t.check("...and restamped", b.row()["acquiredAt"], 50_000)

    b = world()
    at(50_000)
    b.plant({"holderUserId": "u-bob", "holderSessionId": "tab-b", "holderName": "Bob",
             "acquiredAt": "long ago", "expiresAt": 90_000})

    class Alice:
        uid, sub, name = "u-alice", "u_alice", "Alice"

    try:
        got = presence.beat("flipbookVideo", "acme/slots_one", "s1", Alice, "tab-a")
    except Exception as e:  # noqa: BLE001
        got = f"raised {type(e).__name__}"
    t.check("the presence answer survives a bad acquiredAt", got,
            {"holder": {"name": "Bob", "same_user": False, "since": 0}})
    t.check("a number stays a number", (lease.ms(12), lease.ms(12.9), lease.ms(None)),
            (12, 12, 0))


def test_live_and_takeable_agree_at_the_edge() -> None:
    """L3. At `now == expiresAt` the row was not takeable and not held either."""
    b = world()
    at(1_000)
    lease.acquire(KEY, B)                          # expires at 46_000
    for now, live in ((45_999, True), (46_000, True), (46_001, False)):
        at(now)
        t.check(f"at {now}: held_by and is_takeable give one answer",
                (lease.held_by(KEY) is not None, lease.is_takeable(b.row(), A, now)),
                (live, not live))
    t.check("an expired lease is taken by the next claimant", lease.acquire(KEY, A), True)
    t.check("...as a fresh acquisition", b.row()["acquiredAt"], 46_001)


def test_it_fails_open() -> None:
    def down(*_a, **_k):
        raise RuntimeError("store is down")

    world()
    storage.get_with_etag = down
    t.check("an unreadable store holds nobody",
            (lease.acquire(KEY, A), lease.heartbeat(KEY, A)), (True, True))
    world()
    storage.put = down
    t.check("an unwritable store holds nobody",
            (lease.acquire(KEY, A), lease.takeover(KEY, A)), (True, True))


def main() -> None:
    real = storage.get_with_etag, storage.put, storage.delete
    real_now = lease._now_ms
    try:
        t.run(test_the_claim_is_conditional, test_a_takeover_is_not_renewed_over,
              test_losing_the_swap_to_ourselves_is_still_holding,
              test_a_malformed_row_is_an_expired_one,
              test_live_and_takeable_agree_at_the_edge, test_it_fails_open)
    finally:
        storage.get_with_etag, storage.put, storage.delete = real
        lease._now_ms = real_now
    t.exit()


if __name__ == "__main__":
    main()
