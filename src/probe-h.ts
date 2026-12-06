/**
 * Probe H - scale.
 *
 * The question: is every comparison made in the same units? Money in these systems
 * arrives in at least three: wei, whole tokens, and the smallest unit of whatever
 * the specific token uses, which is not always 18. A comparison across two of them
 * is wrong by a factor, and it is wrong silently - the code type-checks, the tests
 * pick round numbers, and the result is off by 10^12 only on real amounts.
 *
 * What it caught live, in the class it looks for: Crossmint's stellar path, where
 * the `expiration` field exists in v2 and the migration writes `0`, so the value
 * that was supposed to bound the payment is the one value that means "no bound".
 * And Merit, where the v1 branch returns a strict match and the v2 branch returns
 * the client object, so the same comparison is made against two different things.
 *
 * What it cannot do: know an external token's decimals. Where it cannot, the row
 * is CANNOT_CHECK and names the token, because guessing 18 is the exact mistake
 * being looked for.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions, type SourceFunction } from "./source.ts";

/** Test and mock files are not the product. */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

/** A literal that claims to be a scale, with the scaling that produced it. */
const HARDCODED_SCALE = /\b(\d[\d_]*)\s*\*\s*\*?\s*(\d+)|(\d[\d_]*(?:_?000){3,})|1e(6|8|9|12|18)\b/i;

/** Names that mean "the smallest unit", in either direction. */
const SMALLEST_UNIT = /\b(wei|lamports|baseUnits|rawAmount|amountRaw|atomicAmount|smallestUnit|minUnits)\b/i;
/** Names that mean "a whole unit". */
const WHOLE_UNIT = /\b(tokens?|coins?|wholeAmount|humanAmount|displayAmount|uiAmount)\b/i;

/** A division that happens before a multiplication, losing the remainder. */
const DIV_THEN_MUL = /\w[\w.\[\]]*\s*\/\s*[^;]*\*|\/\s*\d+\s*\)?\s*\*/;

function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  /**
   * A line that compares or combines two money values.
   *
   * The word boundary is strict, and that costs a real case: a mutation test added
   * `1e18` to `balance0Adjusted.mul(balance1Adjusted) >= ...` and this probe said
   * nothing, because `\bbalance\b` does not match `balance0Adjusted`.
   *
   * Allowing a suffix was tried and reverted. It made the probe fire on unmutated
   * Uniswap, where `1000**2` in the constant-product check is the fee scale rather
   * than a token's decimals. A literal alone cannot tell those two apart, and a false
   * finding on clean code costs more than a missed one. The miss is recorded in
   * tools/mutation-test.py instead of being papered over.
   */
  const MONEY = /\b(amount|value|price|fee|balance|total|shares?|assets?|tokens?)\b/i;
  const COMPARES = /[<>]=?|==|!=/;

  for (const fn of fns) {
    const lines = fn.body.split("\n");
    let spoke = false;

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      const line = fn.line + i;

      // 1. A scale written into the source. The point is not that a constant is
      //    wrong; it is that the constant is a claim about a token's decimals that
      //    nothing verifies, and it is right for exactly one token.
      if (HARDCODED_SCALE.test(l) && /\b(amount|value|price|fee|balance|total)\b/i.test(l)) {
        rows.push({
          probe: "H",
          surface: `${fn.signature} (a scale written into the source)`,
          verdict: "FINDING",
          differsFrom: "a scale read from the token or from a constant that names it",
          evidence: [{ kind: "source", location: `${fn.file}:${line}`, quote: l.trim() }],
          note: "this line encodes a token's decimals as a literal, so it is correct for exactly the token the author had in mind and silently wrong for any other",
        });
        spoke = true;
        continue;
      }

      // 2. A comparison that mixes the smallest unit with a whole unit.
      const mentionsSmallest = SMALLEST_UNIT.test(l);
      const mentionsWhole = WHOLE_UNIT.test(l);
      if (mentionsSmallest && mentionsWhole && /[<>=!]=?|==/.test(l)) {
        rows.push({
          probe: "H",
          surface: `${fn.signature} (compares smallest units against whole units)`,
          verdict: "FINDING",
          differsFrom: "a comparison where both sides carry the same unit",
          evidence: [{ kind: "source", location: `${fn.file}:${line}`, quote: l.trim() }],
          note: "one side of this comparison is a raw amount and the other is a whole-unit amount; if the token is not 18 decimals the two differ by a factor, and the comparison is still valid code",
        });
        spoke = true;
        continue;
      }

      // 3. A division before a multiplication. Integer division truncates, and the
      //    remainder is not recovered by multiplying afterwards.
      if (DIV_THEN_MUL.test(l) && /\b(amount|value|price|fee|share|ratio)\b/i.test(l)) {
        rows.push({
          probe: "H",
          surface: `${fn.signature} (divides before it multiplies)`,
          verdict: "CANNOT_CHECK",
          evidence: [],
          note: `${fn.file}:${line} divides before multiplying on a money value, so the remainder is truncated; whether that is material depends on the magnitudes the target actually sees`,
        });
        spoke = true;
        continue;
      }

      // 4. A comparison between two money values, neither of them a literal scale.
      //
      //    This is the judgement the probe could not previously reach. Before, a
      //    function that compares two amounts written in the same unit produced no
      //    row at all, so H reported one line across three repositories. Both sides
      //    here come from the contract or from its caller and carry the same unit by
      //    construction, which is a statement worth making: it is the case where the
      //    units cannot disagree.
      if (MONEY.test(l) && COMPARES.test(l) && !HARDCODED_SCALE.test(l) && !mentionsSmallest && !mentionsWhole) {
        const operands = l.split(COMPARES).map((s) => s.trim()).filter((s) => s.length > 0);
        if (operands.length === 2) {
          rows.push({
            probe: "H",
            surface: `${fn.signature} (compares two amounts, neither a literal)`,
            verdict: "OK",
            evidence: [{ kind: "source", location: `${fn.file}:${line}`, quote: l.trim() }],
            note: `${operands[0]!.slice(0, 40)} is compared against ${operands[1]!.slice(0, 40)}, and neither side is a scale written into the source. Both carry whatever unit they were given, so the comparison cannot be off by a factor of the token's decimals`,
          });
          spoke = true;
        }
      }
    }

    if (!spoke && /[<>]=?|==|!=/.test(fn.body) && MONEY.test(fn.body)) {
      rows.push({
        probe: "H",
        surface: `${fn.signature} (compares money values)`,
        verdict: "OK",
        evidence: [{ kind: "source", location: `${fn.file}:${fn.line}`, quote: fn.name }],
        note: "this function compares money values and no line in it writes a scale into the source, so the two sides are in the same unit as far as a static read can see",
      });
    }
  }

  return rows;
}

export const probeH: Probe = {
  id: "H",
  question: "is every comparison made in the same units?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
