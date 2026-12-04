/**
 * Probe A over source code - the version that can actually find the class.
 *
 * The OpenAPI version compared what specs declared and found nothing, because specs
 * declare shapes, not rules. This one compares what code does: two functions that
 * take the same parameter, where one guards it and the other does not.
 *
 * That is the shape in SPEC.md: a guard that sits on the path where money does not
 * move, and is missing on the path where it does.
 */
import type { Evidence, Row } from "./types.ts";
import { extractFunctions, guardMentions, type SourceFunction } from "./source.ts";

/** Words that mean a function moves value. */
const MOVES_VALUE = /\b(transfer|send|pay|payout|withdraw|refund|release|settle|claim|mint|burn|swap|debit|credit)\b/i;

/** Words that mean a function only reads. */
const READS_ONLY = /\b(get|view|preview|quote|estimate|simulate|check|is[A-Z]|has[A-Z]|balanceOf|allowance)\b/;

/**
 * Files that are not the product.
 *
 * A test or a mock carries a parameter name for the same reason the real function
 * does, so grouping by parameter name alone makes every test the sibling of the
 * code it exercises. On a first run against an unfamiliar repository that produced
 * findings like `test_revertTransferFromNotAuthorized` differing from `mint`, which
 * is noise of exactly the kind that makes a tool untrustworthy.
 */
const NOT_PRODUCT = /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|\.s\.sol$|[Tt]est\.sol$|[Tt]est\.rs$/;

function isProductCode(file: string): boolean {
  return !NOT_PRODUCT.test(file);
}

function movesValue(f: SourceFunction): boolean {
  if (READS_ONLY.test(f.name)) return false;
  if (MOVES_VALUE.test(f.name)) return true;
  // A function that writes a transfer-like call in its body also moves value.
  return /\b(transfer|transferFrom|safeTransfer|sendValue|call\{value)/.test(f.body);
}

/**
 * Are these two plausibly the same operation written twice?
 *
 * Sharing a parameter name is necessary but nowhere near sufficient: `amount` is
 * in half of every codebase. Two more conditions, both cheap and both earned on
 * real repositories:
 *
 *   - they live in the same directory, so they are the same module's business;
 *   - at least one of them moves value, which is the class being hunted. If
 *     neither moves value there is no security claim to make, and that case is
 *     reported as CANNOT_CHECK rather than silently dropped.
 */
function plausibleSiblings(a: SourceFunction, b: SourceFunction): boolean {
  if (!isProductCode(a.file) || !isProductCode(b.file)) return false;
  const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/"));
  if (dirOf(a.file) !== dirOf(b.file)) return false;
  return movesValue(a) || movesValue(b);
}

/** Guards in `f` that test `param`. */
function guardsOn(f: SourceFunction, param: string) {
  return f.guards.filter((g) => guardMentions(g, param));
}

/**
 * Group every function by each parameter name it takes.
 *
 * Siblings are linked by the parameter they share, not by the name they carry. A
 * release and a refund are siblings because both take the payer, and that is exactly
 * where a guard goes missing in practice.
 */
function byParameter(fns: SourceFunction[]): Map<string, SourceFunction[]> {
  const m = new Map<string, SourceFunction[]>();
  for (const f of fns) {
    for (const p of f.params) {
      const l = m.get(p);
      if (l) l.push(f);
      else m.set(p, [f]);
    }
  }
  return m;
}

/**
 * Run Probe A over extracted source.
 *
 * For every parameter name, compare the functions that take it. Where one guards it
 * and another does not, and one of the two moves value, that is a finding. Where
 * neither moves value, it is CANNOT_CHECK rather than a pass, because a missing
 * guard on a getter is not a security claim.
 *
 * One row per unguarded surface, not one per pair. A surface that differs from five
 * guarded siblings is one finding with five comparisons; emitting it five times made
 * the report look five times as large as the work behind it, and a reader who counts
 * rows would have been misled.
 */
export function probeACode(fns: SourceFunction[]): Row[] {
  const rows: Row[] = [];

  for (const [param, group] of [...byParameter(fns).entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length < 2) continue;

    // Every function in this group that leaves `param` unguarded, with the guarded
    // siblings it differs from.
    const unguarded = new Map<SourceFunction, SourceFunction[]>();

    for (const guarded of group) {
      if (guardsOn(guarded, param).length === 0) continue;

      for (const bare of group) {
        if (bare === guarded) continue;
        // Skip if the other side guards this same parameter in any way.
        if (guardsOn(bare, param).length > 0) continue;
        // Skip the same declaration seen twice.
        if (bare.file === guarded.file && bare.line === guarded.line) continue;
        // Skip pairs that share nothing but a common word. Without this the probe
        // reports a test against the function it tests, and `amount` against
        // `amount` in two unrelated modules.
        if (!plausibleSiblings(guarded, bare)) continue;

        const list = unguarded.get(bare);
        if (list) list.push(guarded);
        else unguarded.set(bare, [guarded]);
      }
    }

    for (const [bare, guards] of unguarded) {
      const g = guardsOn(guards[0]!, param)[0]!;
      // The class is a guard missing on a path that moves value. If the unguarded
      // side only reads, a missing guard there is not a security claim, and saying
      // otherwise would be exactly the unearned finding this harness exists to catch.
      if (!movesValue(bare)) {
        rows.push({
          probe: "A",
          surface: `${bare.signature} (${param})`,
          verdict: "CANNOT_CHECK",
          evidence: [],
          note: `${bare.signature} does not guard ${param} where ${guards[0]!.signature} does, but neither side moves value, so the impact is not established`,
        });
        continue;
      }

      const evidence: Evidence[] = [
        {
          kind: "source",
          location: `${bare.file}:${bare.line}`,
          quote: `${bare.signature} - no guard on ${param}`,
        },
        ...guards.slice(0, 3).map((sibling) => {
          const sg = guardsOn(sibling, param)[0]!;
          return {
            kind: "source" as const,
            location: `${sibling.file}:${sibling.line}`,
            quote: `${sibling.signature} - ${sg.kind}(${sg.expression})`,
          };
        }),
      ];

      const others = guards.length > 1 ? `, and ${guards.length - 1} other guarded sibling(s) of the same parameter` : "";

      rows.push({
        probe: "A",
        surface: `${bare.signature} (${param})`,
        verdict: "FINDING",
        evidence,
        differsFrom: `${guards[0]!.signature} at ${guards[0]!.file}:${guards[0]!.line}`,
        note: `${param} is guarded in ${guards[0]!.name} (${g.kind}) and unguarded in ${bare.name}, and one of the two moves value${others}`,
      });
    }
  }

  return rows;
}

/** Convenience: read several files and run the probe. */
export function probeACodeFromFiles(files: Array<{ path: string; text: string }>, targetName?: string): Row[] {
  const fns: SourceFunction[] = [];
  for (const f of files) fns.push(...extractFunctions(f.text, f.path));
  return probeACode(fns);
}
