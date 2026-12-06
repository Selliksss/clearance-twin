/**
 * Read source code into functions we can compare.
 *
 * Probe A over OpenAPI found nothing, because a spec describes the shape of a
 * request and not the rule that governs it. The rule lives in code. So this reads
 * code: for each function, the parameters it takes and the guards it applies.
 *
 * Deliberately a reader, not a parser. It works on the shape that matters here:
 * a function signature, a parameter list, and the checks written inside the body.
 * It does not try to understand the language, and it says so when it cannot tell.
 * See SPEC.md §4, Probe A.
 */
import type { FieldRef } from "./types.ts";
import { readSolidity } from "./solidity.ts";

export interface SourceFunction {
  /** e.g. "release(uint256,address)". */
  signature: string;
  /** The bare name, e.g. "release". */
  name: string;
  /** The file it came from. */
  file: string;
  /** 1-based line of the declaration. */
  line: number;
  /** Parameter names, in order. */
  params: string[];
  /** Guards written in the body: require/assert/revert/if-revert, and modifiers. */
  guards: Guard[];
  /** The whole body text, so a guard can be quoted. */
  body: string;

  /**
   * The fields below are filled in only when the file was parsed rather than read.
   *
   * The regex reader leaves them undefined, and every probe has to behave correctly
   * when they are missing: not knowing the contract a function belongs to is a
   * reason to compare less, never a reason to compare more. SPEC.md names which
   * languages are parsed and which are read.
   */
  /** The contract the function is declared in. */
  contract?: string;
  /** Direct bases of that contract, as written. */
  bases?: string[];
  /** Parameter name to declared type, e.g. `{ to: "address" }`. */
  paramTypes?: Record<string, string>;
  /**
   * The declared type of each parameter, in order.
   *
   * The name-keyed map above cannot describe a function whose parameters are left
   * unnamed, which is ordinary in a Solidity override: `checkTransaction` in a Safe
   * guard declares seven parameters with no names, every one of them wrote to the
   * same key, and the last won. Comparing types through that map reported twelve
   * guards as drifting from their interface when they match it exactly.
   */
  paramTypeList?: string[];
  /** `external`, `public`, `internal` or `private`. */
  visibility?: string;
  /** `payable`, `view`, `pure` or undefined. */
  stateMutability?: string;
  /** Modifiers applied to the declaration. */
  modifiers?: string[];
}

export interface Guard {
  /** "require", "assert", "revert", "modifier", "custom-error". */
  kind: string;
  /** What the guard tests, as written. */
  expression: string;
  /** Line number. */
  line: number;
  /**
   * The message the code states with the check, when it states one.
   *
   * `require(ok, "Must be the owner")` publishes a rule in the same breath as it
   * enforces one. The message is the project's own sentence about itself, which is
   * what Probe C compares code against, and without it C had nothing to read on a
   * target whose README promises nothing.
   */
  message?: string;
}

/** A guard that mentions a parameter is the interesting kind. */
export function guardMentions(guard: Guard, param: string): boolean {
  const re = new RegExp(`\\b${param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
  return re.test(guard.expression);
}

/** The condition a guard tests, without the message it carries. */
function conditionOf(raw: string): string {
  // `amount >= 0, "amount must be positive"` -> `amount >= 0`. The message is a
  // string literal after a top-level comma, and leaving it in made every
  // always-true check unrecognisable because the expression never matched.
  let depth = 0;
  let inString = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === '"' || ch === "'") inString = !inString;
    if (inString) continue;
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) return raw.slice(0, i);
  }
  return raw;
}

/** Guards in `a` whose expression also appears in `b` (normalised). */
function normalise(e: string): string {
  return e.replace(/\s+/g, " ").trim();
}

/**
 * Extract functions from a source file.
 *
 * Handles Solidity and Rust because those are the two the targets are written in.
 * A function is recognised by its declaration and matched to its body by brace
 * counting, which is enough to know what is inside it without parsing the language.
 */
/**
 * Blank out comments without moving any line, so a guard that is commented out is
 * never counted as a guard and every reported line number still points at the real
 * line in the file. Block comments are replaced by spaces, line comments truncated.
 */
export function stripComments(text: string): string {
  const out: string[] = [];
  let inBlock = false;
  for (const line of text.split("\n")) {
    let result = "";
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        const close = line.indexOf("*/", i);
        if (close === -1) {
          result += " ".repeat(line.length - i);
          i = line.length;
        } else {
          result += " ".repeat(close + 2 - i);
          i = close + 2;
          inBlock = false;
        }
        continue;
      }
      const open = line.indexOf("/*", i);
      const lineComment = line.indexOf("//", i);
      if (lineComment !== -1 && (open === -1 || lineComment < open)) {
        result += line.slice(i, lineComment);
        i = line.length;
        continue;
      }
      if (open !== -1) {
        result += line.slice(i, open);
        inBlock = true;
        i = open;
        continue;
      }
      result += line.slice(i);
      i = line.length;
    }
    out.push(result);
  }
  return out.join("\n");
}

/**
 * Whether anyone outside the contract can call this.
 *
 * Before Solidity 0.5 a function with no visibility keyword was **public** - that is what
 * the old default meant, and it is why the wrong-constructor bug worked at all: the
 * misnamed constructor stayed callable by anyone. The parser reports that as `default`,
 * and a probe asking for `public` or `external` skipped every function in the pre-0.5
 * corpus, including Rubixi's `DynamicPyramid` and the Parity wallet library's
 * `initMultiowned`. Modern Solidity requires an explicit visibility, so `default` only
 * appears in the code where it means public.
 */
export function isExternallyCallable(fn: SourceFunction): boolean {
  return fn.visibility === "public" || fn.visibility === "external" || fn.visibility === "default";
}

export function extractFunctions(rawText: string, file: string): SourceFunction[] {
  // Solidity goes through the parser when it can be parsed, because the parse knows
  // things the reader below can only guess at: which contract a function belongs to,
  // what it inherits, the declared type of each parameter, and which modifiers were
  // applied. A file the parser cannot read falls back to the reader rather than
  // emptying the target, and the reader is still the only path for Rust, TypeScript,
  // Move, Cairo and Vyper.
  if (file.endsWith(".sol")) {
    try {
      const contracts = readSolidity(rawText, file);
      const fns = contracts.flatMap((c) => c.functions);
      if (fns.length > 0) return fns;
    } catch {
      // Unparseable, or a dialect the parser does not accept. Read it instead.
    }
  }

  const lines = stripComments(rawText).split("\n");
  const out: SourceFunction[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    // Skip comments so a commented-out guard is never counted as a guard.
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;

    // Solidity: function name(params) visibility ... {
    // Rust:     pub fn name(params) -> T {
    const m =
      /(?:^|\s)function\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(line) ??
      /(?:^|\s)fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(line);
    if (!m) continue;

    const name = m[1]!;
    const paramList = m[2]!;
    const params = paramList
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        // Solidity: "address seller" / Rust: "seller: Address"
        const parts = p.split(/\s+/);
        if (parts.length >= 2) return parts[parts.length - 1]!.replace(/[^A-Za-z0-9_]/g, "");
        const colon = p.split(":");
        return (colon[colon.length - 1] ?? p).trim().replace(/[^A-Za-z0-9_]/g, "");
      })
      .filter((p) => p.length > 0 && p !== "_");

    // Find the body by brace counting from the declaration line.
    let depth = 0;
    let started = false;
    let end = i;
    for (let j = i; j < lines.length; j++) {
      const l = lines[j]!;
      for (const ch of l) {
        if (ch === "{") {
          depth++;
          started = true;
        } else if (ch === "}") {
          depth--;
        }
      }
      if (started && depth <= 0) {
        end = j;
        break;
      }
      if (j - i > 400) {
        end = j;
        break;
      }
    }

    const body = lines.slice(i, end + 1).join("\n");
    const guards: Guard[] = [];

    // Guards: require/assert/revert, Rust assert!/require-style, and modifiers
    // declared on the signature line.
    for (let k = i; k <= end; k++) {
      const bl = lines[k]!;
      const bt = bl.trim();
      if (bt.startsWith("//") || bt.startsWith("*")) continue;

      const req = /\b(require|assert)\s*\(([^;]*)/.exec(bl);
      if (req) guards.push({ kind: req[1]!, expression: normalise(conditionOf(req[2]!)), line: k + 1 });

      const rv = /\brevert\b[^;]*(\(([^;]*)\))?/.exec(bl);
      if (rv && /\brevert\b/.test(bl) && !/\b(function|modifier)\b/.test(bl)) {
        guards.push({ kind: "revert", expression: normalise(rv[2] ?? bt), line: k + 1 });
      }

      // Rust: if cond { return Err / panic / assert!
      const ra = /\b(assert!|assert_eq!|panic!|ensure!)\s*\(([^;]*)/.exec(bl);
      if (ra) guards.push({ kind: ra[1]!, expression: normalise(ra[2]!), line: k + 1 });

      // TypeScript and JavaScript: an explicit throw is the refusal. Without this
      // the reader finds no guard at all in a TS target, which reads as "nothing
      // is checked anywhere" - the loudest possible wrong answer.
      const th = /\bthrow\s+new\s+([A-Za-z_]\w*)\s*\(([^;]*)/.exec(bl);
      if (th) guards.push({ kind: "throw", expression: normalise(th[2] || th[1]!), line: k + 1 });

      // A conditional that ends in revert, throw or return-on-error is a guard too.
      // The condition is what matters, so it is taken from the `if`.
      const cond = /\bif\s*\(([^)]*)\)/.exec(bl);
      if (cond && /\b(revert|throw|panic)\b/.test(bl)) {
        guards.push({ kind: "if", expression: normalise(cond[1]!), line: k + 1 });
      }
    }

    // Modifiers on the declaration line (Solidity), which run before the body.
    const sigLine = lines[i]!;
    // `only[A-Z]` required a capital after `only`, so `onlyowner` - the spelling used
    // throughout the pre-0.5 corpus, and in Rubixi, and in the Parity wallet library -
    // was not recorded as a modifier at all. A contract guarded by `onlyowner` then
    // looked unguarded, which is the difference between a probe reporting the wrong
    // constructor bug and staying silent on it.
    const mods = sigLine.match(
      /\b(only\w+|non_?reentran\w*|whenNotPaused|initializer|authorized|restricted|requires?Auth\w*)\b/gi,
    );
    if (mods) {
      for (const mod of mods) {
        guards.push({ kind: "modifier", expression: mod, line: i + 1 });
      }
    }

    out.push({
      signature: `${name}(${params.join(",")})`,
      name,
      file,
      line: i + 1,
      params,
      guards,
      body,
    });

    i = end;
  }

  return out;
}

/** Every function across several files, keyed by bare name. */
export function functionsByName(fns: SourceFunction[]): Map<string, SourceFunction[]> {
  const m = new Map<string, SourceFunction[]>();
  for (const f of fns) {
    const l = m.get(f.name);
    if (l) l.push(f);
    else m.set(f.name, [f]);
  }
  return m;
}

/** Not used yet, kept so the type import above is honest about intent. */
export type { FieldRef };
