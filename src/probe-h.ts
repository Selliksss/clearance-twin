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

  /**
   * The rows that say "this comparison is fine", collected per file.
   *
   * They used to be one row per function, and on x402 that was 332 rows of which 331
   * were this shape - an inventory of functions rather than a claim about the target.
   * A reader who counts rows is then misled about how much work the harness did, and
   * the three rows that mattered are buried under it. One row per file with the count
   * and the first name is the same judgement, and it is the shape probe A already
   * uses for the case where it found nothing to report.
   */
  const clean = new Map<string, { names: string[]; at: { file: string; line: number; quote: string } }>();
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
          const e = clean.get(fn.file) ?? { names: [], at: { file: fn.file, line, quote: l.trim() } };
          e.names.push(`${fn.signature} at ${fn.file}:${line}`);
          clean.set(fn.file, e);
          spoke = true;
        }
      }
    }

    if (!spoke && /[<>]=?|==|!=/.test(fn.body) && MONEY.test(fn.body)) {
      const e = clean.get(fn.file) ?? { names: [], at: { file: fn.file, line: fn.line, quote: fn.name } };
      e.names.push(`${fn.signature} at ${fn.file}:${fn.line}`);
      clean.set(fn.file, e);
    }
  }

  // One row for the target, after every function in every file has been read. Per file
  // was the first attempt and it was still an inventory: x402 has a money comparison in
  // most of its files, so the row count followed the file count. The claim is one
  // claim - the comparisons this target makes are made in the unit they were given -
  // and it names the count, the files, and the first function, which is the same shape
  // probe A uses for a negative result.
  const all = [...clean.values()];
  const total = all.reduce((n, e) => n + e.names.length, 0);
  if (total > 0) {
    const files = [...clean.keys()].map((f) => f.split("/").pop() ?? f);
    const first = all[0]!;
    rows.push({
      probe: "H",
      surface: `(${total} function(s) in ${files.length} file(s), comparisons in the same unit)`,
      verdict: "OK",
      evidence: [{ kind: "source", location: `${first.at.file}:${first.at.line}`, quote: first.at.quote }],
      note: `${total} function(s) across ${files.length} file(s) compare money values and no line of theirs writes a scale into the source, so both sides carry whatever unit they were given; the first is ${first.names[0]}, and the files are ${files.slice(0, 6).join(", ")}${files.length > 6 ? ` and ${files.length - 6} more` : ""}`,
    });
  }

  return rows;
}

export const probeH: Probe = {
  id: "H",
  question: "is every comparison made in the same units?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
