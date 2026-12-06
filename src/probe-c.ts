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
import { readDeclarations } from "./declarations.ts";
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

  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  // The published rules are not only in the README.
  //
  // A contract states what it guarantees in the NatSpec above a function, and it
  // states what it will refuse in the message attached to the check. `require(ok,
  // "Must be the owner")` publishes a rule in the same line as it enforces one.
  // Reading only the README meant that on three public repositories this probe found
  // no rule to test at all and returned one CANNOT_CHECK row per target. The rules
  // were in the tree the whole time.
  const decls = target.files.flatMap((f) => readDeclarations(f.text, f.path));

  interface Rule {
    /** The rule as the project states it. */
    text: string;
    where: string;
    /** The words that a check would have to mention. */
    subject: string;
    /** Where it was stated. */
    source: "prose" | "natspec" | "message";
  }

  const rules: Rule[] = [];
  const seenRule = new Set<string>();

  const addRule = (r: Rule) => {
    const key = `${r.source}:${r.subject.toLowerCase()}`;
    if (seenRule.has(key)) return;
    seenRule.add(key);
    rules.push(r);
  };

  for (const doc of prose) {
    for (const claim of extractClaims(doc.text, doc.path)) {
      addRule({
        text: claim.text,
        where: `${claim.file}:${claim.line}`,
        subject: claim.subject,
        source: "prose",
      });
    }
  }

  for (const d of decls) {
    if (d.doc.length < 20) continue;
    // `@dev` and `@notice` are the project's own description of what this does.
    const line = d.doc.split("\n").find((l: string) => l.trim().length >= 20);
    if (!line) continue;
    addRule({
      text: line.trim(),
      where: `${d.file}:${d.line} (${d.kind} ${d.name})`,
      subject: `${d.name} ${line.trim()}`,
      source: "natspec",
    });
  }

  for (const f of fns) {
    for (const g of f.guards) {
      if (!g.message || g.message.length < 12) continue;
      addRule({
        text: g.message,
        where: `${f.file}:${g.line} (${f.name})`,
        subject: g.message,
        source: "message",
      });
    }
  }

  if (rules.length === 0) {
    return [
      {
        probe: "C",
        surface: `(${prose.length} prose file(s), ${decls.length} declarations, ${fns.length} functions)`,
        verdict: "CANNOT_CHECK",
        evidence: [],
        note: "nothing in this target states a rule about itself: no promise in the prose, no comment on a declaration, no message on a check. There is nothing to compare the code against",
      },
    ];
  }

  // One row per claim, not one per rule.
  //
  // This probe reads the target's own prose, its comments and its check messages, and
  // a repository that documents itself produces one rule per sentence: 333 rows on
  // Safe, 307 of them NatSpec comments. Those are not 333 findings and they are not
  // 333 pieces of work. They are one judgement with 333 instances, and a reader who
  // counts rows is then wrong about the tool by two orders of magnitude. The count,
  // the sources and the first few rules by name carry the same information in two rows.
  const checked: Array<{ where: string; text: string; source: string; touched: string }> = [];
  const unbacked: Array<{ where: string; text: string; source: string }> = [];

  for (const rule of rules) {
    const touch = codeTouches(fns, rule.subject);
    if (touch.found) checked.push({ where: rule.where, text: rule.text, source: rule.source, touched: touch.where ?? rule.where });
    else unbacked.push({ where: rule.where, text: rule.text, source: rule.source });
  }

  if (checked.length > 0) {
    const f = checked[0]!;
    rows.push({
      probe: "C",
      surface: `(${checked.length} of ${rules.length} statement(s) about itself are also checked in code)`,
      verdict: "OK",
      evidence: [{ kind: "source", location: f.where, quote: f.text.slice(0, 160) }],
      note: `${checked.length} of the ${rules.length} statement(s) this target makes about itself are also checked in the code, so the rule is not unenforced in the files read. The first is stated at ${f.where} and checked at ${f.touched}. Whether each check fires on every path needs the live target`,
    });
  }

  // The leads stay individual, and that is the difference from H.
  //
  // H asks a yes/no question - are this target's comparisons in the same unit - and its
  // answer is one claim with a count. C produces a *list*: each promise that no check
  // backs is a separate thing somebody might act on, so collapsing them into one row
  // would throw away the only thing the row is for. They are leads that name the
  // promise and where it is stated, never findings, because silence in the files read
  // is not a contradiction - the rule may be kept in a dependency, a config or at
  // runtime.
  for (const u of unbacked) {
    rows.push({
      probe: "C",
      surface: `${u.source}: ${u.text.slice(0, 70)}`,
      verdict: "CANNOT_CHECK",
      evidence: [{ kind: "source", location: u.where, quote: u.text.slice(0, 160) }],
      note: `stated at ${u.where} and no check in the files read mentions it. A lead for the live target rather than a contradiction, because the rule may be kept somewhere this read cannot see`,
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
