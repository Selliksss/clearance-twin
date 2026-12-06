/**
 * Read what a project promises about itself.
 *
 * Probe C's question is whether a platform can be made to break its own published
 * rule. The live half of that needs a target that answers; the static half is
 * cheaper and catches a different thing: a promise in the prose with no code
 * behind it at all.
 *
 * The spec names the shape exactly. The rule does not fire, and the surface does
 * not answer "I cannot check" - it answers a confident "clean". This finds the
 * first half of that: the sentence that promises, and the absence of anything
 * that would keep it.
 */
import { readFile, readdir, stat } from "node:fs/promises";
import { join, extname } from "node:path";

/** A sentence in which the project says what it guarantees. */
export interface Claim {
  /** The file it was found in. */
  file: string;
  /** Line number, 1-based. */
  line: number;
  /** The sentence, trimmed to something quotable. */
  text: string;
  /** The verb that carries the promise. */
  verb: string;
  /** What the promise is about, as named in the sentence. */
  subject: string;
}

/**
 * Verbs that promise enforcement. Deliberately narrow: "supports" and "provides"
 * are marketing, "validates" and "rejects" are claims about behaviour that can be
 * false, and only the second kind is worth checking.
 */
const PROMISING = [
  "validates",
  "validate",
  "verifies",
  "verify",
  "checks",
  "check",
  "enforces",
  "enforce",
  "rejects",
  "reject",
  "requires",
  "require",
  "blocks",
  "block",
  "prevents",
  "prevent",
  "guarantees",
  "guarantee",
  "ensures",
  "ensure",
  "refuses",
  "refuse",
];

/** Prose files worth reading. */
const PROSE = new Set([".md", ".mdx", ".txt", ".rst"]);

/**
 * Documentation about how to contribute, not about what the software does.
 *
 * "Check the code style" and "new schemes require thorough review" are promises
 * about a process, not about behaviour, and they have no code behind them by
 * definition. Reading them made the first run against a real repository produce
 * six findings from a CONTRIBUTING file.
 */
const PROCESS_DOCS = new Set([
  "CONTRIBUTING",
  "CODE_OF_CONDUCT",
  "CHANGELOG",
  "HISTORY",
  "RELEASING",
  "GOVERNANCE",
  "MAINTAINERS",
  "SUPPORT",
  "AUTHORS",
  "AGENTS",
  "CLAUDE",
]);

/**
 * Only the project's own statement about itself.
 *
 * A README says what this software does. A file under `docs/` usually describes a
 * protocol, a specification or a how-to, and every sentence in it about behaviour
 * is then read as a promise the code must keep. On x402 - a documentation-heavy
 * repository whose docs describe a protocol the code merely implements - that
 * produced twenty-five findings, of which nearly all were descriptions rather
 * than claims. The probe reads the root documents and stops there.
 */
export function isProseFile(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const stem = base.replace(/\.[a-z]+$/i, "").toUpperCase();
  if (PROCESS_DOCS.has(stem)) return false;
  if (!PROSE.has(extname(base).toLowerCase())) return false;

  // Depth of 1 means "at the root of the target", which is where a project says
  // what it is. A README inside a package is still the package's own claim.
  const parts = path.split("/").filter(Boolean);
  const dirs = parts.slice(0, -1);
  if (dirs.length <= 1) return true;
  // A README nested anywhere is a component's own claim about that component.
  return stem === "README";
}

/**
 * A subject is what the sentence says the promise applies to: the noun the verb
 * governs. Kept as the words following the verb, because that is what a code
 * search can be built from.
 */
function subjectAfter(sentence: string, verb: string): string | null {
  const idx = sentence.toLowerCase().indexOf(verb.toLowerCase());
  if (idx === -1) return null;
  const tail = sentence.slice(idx + verb.length).replace(/^[^A-Za-z_]+/, "");
  // Up to the end of the clause, and only the first few words.
  const words = tail.split(/[\s,;:.]+/).filter(Boolean).slice(0, 4);
  // Drop leading articles and pronouns, which carry nothing.
  while (words.length && /^(the|a|an|that|this|its|their|all|any|every)$/i.test(words[0]!)) {
    words.shift();
  }
  return words.length ? words.join(" ") : null;
}

/**
 * A negated verb is not a promise. "It does not check anything off chain" reads as
 * a claim that it *does* check something if the negation is ignored, and that is
 * the opposite of what the sentence says.
 */
function isNegated(sentence: string, verb: string): boolean {
  const lower = sentence.toLowerCase();
  const idx = lower.indexOf(verb.toLowerCase());
  if (idx === -1) return false;
  const before = lower.slice(Math.max(0, idx - 24), idx);
  return /\b(not|never|no|cannot|can't|doesn't|don't|isn't|aren't|without)\b/.test(before);
}

/** Extract claims from a block of prose. */
export function extractClaims(text: string, file: string): Claim[] {
  const out: Claim[] = [];
  const lines = text.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    // Headings and code fences are not promises.
    if (/^\s*#/.test(raw) || /^\s*```/.test(raw)) continue;

    // Sentence-split so a claim is one quotable unit.
    for (const sentence of raw.split(/(?<=[.!?])\s+/)) {
      const s = sentence.trim();
      if (s.length < 20 || s.length > 400) continue;
      // Tables and badges carry words but not claims.
      if (/^\|/.test(s) || /^\[!\[/.test(s)) continue;
      // A list item about a process step is not a claim about behaviour.
      if (/^[-*]\s+(check|run|read|see|open|use|add|update|ensure you)\b/i.test(s)) continue;

      for (const verb of PROMISING) {
        const re = new RegExp(`\\b${verb}\\b`, "i");
        if (!re.test(s)) continue;
        if (isNegated(s, verb)) break;
        const subject = subjectAfter(s, verb);
        if (!subject) continue;
        out.push({ file, line: i + 1, text: s, verb: verb.toLowerCase(), subject });
        break;
      }
    }
  }

  return out;
}

/** Read every prose file under a root, up to a sane limit. */
export async function readProse(root: string, maxFiles = 40): Promise<Array<{ path: string; text: string }>> {
  const out: Array<{ path: string; text: string }> = [];
  const SKIP = new Set(["node_modules", "target", "dist", "build", "vendor", ".git"]);

  async function walk(dir: string) {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxFiles) return;
      if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (isProseFile(full)) {
        // The full path, not the basename: the rule about which documents are the
        // project's own claim is about where they sit, and passing only the name
        // made every nested file look like a root document.
        try {
          out.push({ path: full, text: await readFile(full, "utf8") });
        } catch {
          // unreadable, skip
        }
      }
    }
  }

  const st = await stat(root).catch(() => null);
  if (st?.isFile()) {
    // A single file is only prose if it is prose. Reading it regardless of
    // extension made a lone `.sol` target answer with its own `require(...)`
    // lines presented as the project's published promises, which is the one
    // thing this probe must never do: it read the code as the claim about the
    // code. Found by pointing the harness at the escrow fixture, whose file is
    // the only thing there.
    return isProseFile(root) ? [{ path: root, text: await readFile(root, "utf8") }] : [];
  }
  await walk(root);
  return out;
}
