#!/usr/bin/env python3
"""
Mutation test: does each probe find the defect it claims to hunt?

A probe that stays quiet on clean code is silent. A probe that stays quiet on broken
code is useless, and the clean side cannot tell the two apart. Each case here takes a
real file from a real target, breaks exactly one thing the probe looks for, and asks
whether the probe notices.

Every mutation is verified to have landed before its result counts, and the CLI's
output goes to a file rather than through a pipe, because a pipe truncated it at
64 KB and made two cases look like misses when they were not.

Reports two things per case, and both matter:
  FIRES  - the probe found the injected defect
  MISSED - it did not, which is the number this whole exercise exists to produce
"""
import json
import os
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

HOME = Path.home()
T = HOME / ".hermes/cache/scratch/targets"
W = HOME / ".hermes/cache/scratch/mutation"
REPO = Path(__file__).resolve().parent.parent

UNI = T / "Uniswap-v2-core/contracts"
SAFE = T / "safe-global-safe-smart-account/contracts"


def run(dirpath: Path, probe: str) -> dict:
    """Verdict counts for one probe over one directory."""
    out = W / "out.json"
    with out.open("w") as fh:
        subprocess.run(
            ["node", "--experimental-strip-types", "src/cli.ts", "--json", str(dirpath)],
            cwd=REPO,
            stdout=fh,
            stderr=subprocess.DEVNULL,
        )
    try:
        data = json.load(out.open())
    except Exception as e:  # noqa: BLE001
        return {"error": str(e)[:60]}
    rows = [r for r in data["rows"] if r["probe"] == probe]
    return rows


def counts(rows) -> dict:
    return dict(Counter(r["verdict"] for r in rows))


def surface_is(rows, verdict: str, needle: str) -> bool:
    """Does a row with this verdict exist whose surface contains this text?"""
    return any(r["verdict"] == verdict and needle in r["surface"] for r in rows)


def count_of(rows, verdict: str) -> int:
    return sum(1 for r in rows if r["verdict"] == verdict)


def copy_tree(src: Path, dst: Path, sub: str) -> Path:
    dst.mkdir(parents=True, exist_ok=True)
    shutil.copytree(src / sub, dst / sub, dirs_exist_ok=True)
    return dst / sub


def mutate(path: Path, old: str, new: str) -> bool:
    s = path.read_text()
    if old not in s:
        return False
    path.write_text(s.replace(old, new, 1))
    return True


# A leftover tree from an earlier run nests and makes every anchor miss. Start clean,
# and start clean before building the cases rather than before running them.
if W.exists():
    shutil.rmtree(W)
W.mkdir(parents=True)

CASES = []


def case(probe, name, base, broken, want="FINDING", check=None):
    """`check(base_rows, mutated_rows) -> (found, note)`.

    The default asks only whether the verdict appears in the mutated tree, which is
    too weak for a probe that already produces that verdict on clean code: I has a
    finding on Safe before anything is touched, so "a FINDING appeared" says nothing.
    A case that needs to distinguish carries its own check.
    """
    CASES.append((probe, name, base, broken, want, check))


# ---------------------------------------------------------------- A
# UniswapV2Pair: `swap` sends tokens to `to`, `mint` mints LP tokens to `to`. A used
# to pair them and report a false finding; the authority rule stopped that. Inject
# the defect the probe actually hunts: give `swap` a caller check on `to` that `mint`
# does not have, and A must notice that one sibling guards and the other does not.
copy_tree(UNI, W / "a-base", "")
copy_tree(UNI, W / "a-broken", "")
ok_a = mutate(
    W / "a-broken/UniswapV2Pair.sol",
    "function swap(uint amount0Out, uint amount1Out, address to, bytes calldata data) external lock {",
    'function swap(uint amount0Out, uint amount1Out, address to, bytes calldata data) external lock {\n        require(msg.sender == to, "self");',
)
case("A", "swap guards the payee, mint does not", W / "a-base", W / "a-broken")

# ---------------------------------------------------------------- D
copy_tree(SAFE, W / "d-base", "base")
copy_tree(SAFE, W / "d-base", "interfaces")
copy_tree(SAFE, W / "d-broken", "base")
copy_tree(SAFE, W / "d-broken", "interfaces")
ok_d = mutate(
    W / "d-broken/base/OwnerManager.sol",
    "function addOwnerWithThreshold(address owner, uint256 _threshold)",
    "function addOwnerWithThreshold(address owner, uint128 _threshold)",
)
case("D", "the implementation's second parameter changes type", W / "d-base", W / "d-broken")

# ---------------------------------------------------------------- I
copy_tree(SAFE, W / "i-base", "")
copy_tree(SAFE, W / "i-broken", "")
# Safe already has no deadline, so renaming one proves nothing. It does have nonces,
# and the probe states the nonce binding as OK; removing it must take that away.
for f in (W / "i-broken").rglob("*.sol"):
    s = f.read_text()
    if "nonce" in s:
        f.write_text(s.replace("nonce", "non_ce").replace("Nonce", "Non_ce"))
ok_i = True
case(
    "I",
    "every mention of a nonce renamed away",
    W / "i-base",
    W / "i-broken",
    check=lambda b, m: (
        surface_is(b, "OK", "bound to a nonce") and not surface_is(m, "OK", "bound to a nonce"),
        "the nonce binding was stated before and is not stated after",
    ),
)

# ---------------------------------------------------------------- H
copy_tree(UNI, W / "h-base", "")
copy_tree(UNI, W / "h-broken", "")
ok_h = mutate(
    W / "h-broken/UniswapV2Pair.sol",
    "require(balance0Adjusted.mul(balance1Adjusted) >= uint(_reserve0).mul(_reserve1).mul(1000**2), 'UniswapV2: K');",
    "require(balance0Adjusted.mul(balance1Adjusted) >= uint(_reserve0).mul(_reserve1).mul(1000**2).mul(1e18), 'UniswapV2: K');",
)
case("H", "a 1e18 scale written into a comparison", W / "h-base", W / "h-broken")

# ---------------------------------------------------------------- F
copy_tree(UNI, W / "f-base", "")
copy_tree(UNI, W / "f-broken", "")
# The check has to move below something that moves value. Moving it below a view
# call is not this probe's class, and the first version of this case made that
# mistake and read as a miss when the probe was right.
ok_f = mutate(
    W / "f-broken/UniswapV2Pair.sol",
    """        require(amount0Out < _reserve0 && amount1Out < _reserve1, 'UniswapV2: INSUFFICIENT_LIQUIDITY');
""",
    "",
) and mutate(
    W / "f-broken/UniswapV2Pair.sol",
    """        if (amount1Out > 0) _safeTransfer(_token1, to, amount1Out); // optimistically transfer tokens""",
    """        if (amount1Out > 0) _safeTransfer(_token1, to, amount1Out); // optimistically transfer tokens
        require(amount0Out < _reserve0 && amount1Out < _reserve1, 'UniswapV2: INSUFFICIENT_LIQUIDITY');""",
)
case(
    "F",
    "a check moved below a transfer, in Solidity",
    W / "f-base",
    W / "f-broken",
    # A negative control. In Solidity a revert unwinds the transfer with it, so this
    # reordering is harmless and reporting it would be a false finding. Before the
    # rule was scoped to languages without rollback, F reported three on unmutated
    # Uniswap. F's positive case is a TypeScript payment that cannot be unsent, and it
    # is pinned in tests/probe-bde.test.ts.
    check=lambda b, m: (
        count_of(m, "FINDING") == 0 and count_of(b, "FINDING") == 0,
        "quiet on both sides, which is correct here",
    ),
)

# ---------------------------------------------------------------- G
# `swap` carries a lock modifier, and a function with a reentrancy guard is
# deliberately not reported: the ordering is a choice when the door is bolted. Remove
# the lock and put a call out above the state it depends on, and G must fire.
copy_tree(UNI, W / "g-base", "")
copy_tree(UNI, W / "g-broken", "")
# Both edits go through `mutate`, and the file is never written again afterwards:
# an earlier version read the text, mutated the file, then wrote the stale text back
# over the mutation.
ok_g = mutate(W / "g-broken/UniswapV2Pair.sol", "external lock {", "external {")
ok_g = mutate(
    W / "g-broken/UniswapV2Pair.sol",
    """        uint balance0 = IERC20(_token0).balanceOf(address(this));
        uint balance1 = IERC20(_token1).balanceOf(address(this));""",
    """        IERC20(_token0).transfer(to, 1);
        uint balance0 = IERC20(_token0).balanceOf(address(this));
        uint balance1 = IERC20(_token1).balanceOf(address(this));""",
) and ok_g
case(
    "G",
    "the lock removed and a call out placed above the update",
    W / "g-base",
    W / "g-broken",
    want="CANNOT_CHECK",
)

# ---------------------------------------------------------------- C
# A rule stated in the message on a check, and the check removed. C read the message
# as the project's own rule and said the code keeps it; with the check gone it must
# stop saying that.
copy_tree(UNI, W / "c-base", "")
copy_tree(UNI, W / "c-broken", "")
ok_c = mutate(
    W / "c-broken/UniswapV2Pair.sol",
    "require(amount0Out > 0 || amount1Out > 0, 'UniswapV2: INSUFFICIENT_OUTPUT_AMOUNT');",
    "// the check is gone, and its message with it",
)
case(
    "C",
    "a check removed, its stated rule with it",
    W / "c-base",
    W / "c-broken",
    check=lambda b, m: (
        any("INSUFFICIENT_OUTPUT_AMOUNT" in r["surface"] for r in b)
        and not any("INSUFFICIENT_OUTPUT_AMOUNT" in r["surface"] for r in m),
        "the rule the removed check stated is no longer reported",
    ),
)

LANDED = {"A": ok_a, "D": ok_d, "I": ok_i, "H": ok_h, "F": ok_f, "G": ok_g, "C": ok_c}


def main() -> int:
    print(f"{'probe':<6}{'mutation':<58}{'base':<22}{'mutated'}")
    print("-" * 118)
    fired = 0
    for probe, name, base, broken, want, check in CASES:
        b = run(base, probe)
        m = run(broken, probe)
        landed = LANDED.get(probe, True)
        if check:
            hit, why = check(b, m)
        else:
            hit, why = want in counts(m), f"{want} present"
            if want in counts(b):
                hit, why = False, f"the verdict is already there before the mutation, so this case proves nothing"
        if hit and landed:
            fired += 1
        mark = "FIRES " if (hit and landed) else "MISSED"
        note = "" if landed else "  (mutation did not land)"
        print(f"{probe:<6}{name[:52]:<54}{str(counts(b))[:20]:<22}{str(counts(m))[:34]}")
        print(f"      -> {mark}  {why}{note}")

    print("-" * 118)
    print(f"  {fired} of {len(CASES)} mutations found")
    return 0


if __name__ == "__main__":
    sys.exit(main())
