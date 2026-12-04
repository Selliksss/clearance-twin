/**
 * Probe C - the platform's own rule, against itself.
 *
 * The question: can an invariant the platform calls its own be broken by a lawful,
 * cheap action? (SPEC-probes, "Зонд 3".)
 *
 * The static half, which needs no live target and no model: a promise in the prose
 * and nothing in the code that would keep it. The spec names the exact shape of
 * the failure - the rule does not fire, and the surface does not answer "I cannot
 * check" but a confident "clean". This finds the first half: the sentence that
 * promises, and the absence of any guard that would enforce it.
 *
 * What it caught live: Voicescape C. The published rule was "half or more of the
 * tips on a page are the owner's own", and five self-tips came back `clean` with
 * `self_tip_count: 0`, while a different call resolved the same fact correctly.
 *
 * What this cannot do, and says so: decide that a guard which exists is reached,
 * or that the rule is correctly applied at runtime. Where the code does mention
 * the promised subject, the row is CANNOT_CHECK rather than a pass, because the
 * static read cannot tell enforcement from a name.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractClaims, readProse } from "./claims.ts";
import { extractFunctions, stripComments, type SourceFunction } from "./source.ts";

/** Test and mock files are not the product. */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

/** Words too common to be evidence that the code implements a promise. */
const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "it",
  "that",
  "this",
  "and",
  "or",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "by",
  "as",
  "is",
  "are",
  "be",
  "not",
  "no",
  "only",
  "each",
  "any",
  "all",
  "its",
  "their",
  "before",
  "after",
  "when",
  "than",
  "then",
  "than",
]);

/** The content words of a subject phrase. */
function keywords(subject: string): string[] {
  return subject
    .split(/[^A-Za-z0-9_]+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/**
 * Does the code contain anything that could keep this promise?
 *
 * Two things count, and both are deliberately generous, because a false FINDING
 * here would be exactly the unearned claim this harness exists to catch:
 *   - a guard whose expression mentions the subject;
 *   - a function whose name mentions it and which contains any guard at all.
 */
function codeTouches(fns: SourceFunction[], subject: string): { found: boolean; where?: string } {
  const words = keywords(subject);
  if (words.length === 0) return { found: true }; // nothing to search on: give the benefit

  const bodyOf = (f: SourceFunction) => stripComments(f.body).toLowerCase();

  for (const f of fns) {
    const name = f.name.toLowerCase();
    const nameHits = words.some((w) => name.includes(w));
    const guardHit = f.guards.find((g) => words.some((w) => g.expression.toLowerCase().includes(w)));
    if (guardHit) return { found: true, where: `${f.file}:${guardHit.line}` };
    if (nameHits && f.guards.length > 0) return { found: true, where: `${f.file}:${f.line}` };
    // A body that mentions the subject and refuses in some way counts too.
    if (nameHits && /\b(revert|require|assert|throw|raise|refuse)\b/.test(bodyOf(f))) {
      return { found: true, where: `${f.file}:${f.line}` };
    }
  }

  return { found: false };
}

async function overSource(target: Extract<Target, { kind: "source" }>): Promise<Row[]> {
  const rows: Row[] = [];

  const prose = await readProse(target.origin);
  if (prose.length === 0) {
    return [
      {
        probe: "C",
        surface: "(no prose found)",
        verdict: "CANNOT_CHECK",
        evidence: [],
        note: "this target has no README or documentation to read promises from, so there is no published rule to compare the code against",
      },
    ];
  }

  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  // One row per distinct promise, not per occurrence: the same sentence in a
  // README and in a docs copy is one claim.
  const seen = new Set<string>();

  for (const doc of prose) {
    for (const claim of extractClaims(doc.text, doc.path)) {
      const key = `${claim.verb}:${claim.subject.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const touch = codeTouches(fns, claim.subject);
      const location = `${claim.file}:${claim.line}`;

      if (touch.found) {
        rows.push({
          probe: "C",
          surface: `${claim.verb} ${claim.subject}`,
          verdict: "CANNOT_CHECK",
          evidence: [],
          note: `"${claim.text.slice(0, 120)}" (${location}); the code mentions this subject at ${touch.where}, but whether the rule actually fires needs the live target`,
        });
      } else {
        // Silence in the files that were read is not a contradiction. The rule may
        // live in a dependency, in a config, in generated code or in the runtime, and
        // a static read cannot tell a promise nobody kept from one kept out of sight.
        // Reporting this as a finding was the single largest source of noise on a
        // first run: on x402 it produced twelve, all of them README sentences with no
        // guard named after them. They are leads for the live half, so they are
        // labelled as leads.
        rows.push({
          probe: "C",
          surface: `${claim.verb} ${claim.subject}`,
          verdict: "CANNOT_CHECK",
          evidence: [
            {
              kind: "source",
              location,
              quote: claim.text.slice(0, 160),
            },
          ],
          note: `the project promises to ${claim.verb} ${claim.subject} and no guard in the files read mentions it; that is a lead for the live target, not a contradiction, because the rule may be kept somewhere this read cannot see`,
        });
      }
    }
  }

  if (rows.length === 0) {
    rows.push({
      probe: "C",
      surface: `(${prose.length} prose file(s))`,
      verdict: "CANNOT_CHECK",
      evidence: [],
      note: "no sentence in the documentation made a checkable promise about behaviour, so there is no published rule to test",
    });
  }

  return rows;
}

export const probeC: Probe = {
  id: "C",
  question: "does the code keep the rule the project publishes about itself?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
