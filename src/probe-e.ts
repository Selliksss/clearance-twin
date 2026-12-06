/**
 * Probe E - forgeable records.
 *
 * The question: which records that reputation or accounting leans on can be
 * authored from outside? (SPEC-probes, "Зонд 5".)
 *
 * The static half: an event whose every argument is a function parameter. If the
 * caller supplies the whole event, the event proves nothing on its own - it is a
 * statement by the caller wearing the platform's name. Whether anything downstream
 * leans on it is the live question, and this probe does not pretend to answer it.
 *
 * What it caught live: Voicescape B2, second half. `PurchaseCompleted(buyer,
 * seller, listingRef, amount, fee)` was written entirely by the caller, so it
 * could not by itself support reputation. The platform was reading it as though it
 * could.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions, stripComments } from "./source.ts";

interface Emit {
  event: string;
  args: string[];
  file: string;
  line: number;
  /** The function it was emitted from, when the emit sits inside one. */
  inFunction?: string;
  /** Parameters of that function, so we can tell caller-supplied from derived. */
  functionParams: string[];
}

/** Every `emit Name(a, b, c)` in a file, with the enclosing function when there is one. */
function collectEmits(text: string, file: string): Emit[] {
  const clean = stripComments(text);
  const lines = clean.split("\n");
  const fns = extractFunctions(text, file);
  const out: Emit[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = /\bemit\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(line);
    if (!m) continue;

    const args = m[2]!
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);

    // The innermost function whose body contains this line.
    const enclosing = fns
      .filter((f) => f.line <= i + 1 && i + 1 <= f.line + f.body.split("\n").length)
      .sort((a, b) => b.line - a.line)[0];

    out.push({
      event: m[1]!,
      args,
      file,
      line: i + 1,
      inFunction: enclosing?.name,
      functionParams: enclosing?.params ?? [],
    });
  }

  return out;
}

/** Does this argument expression read only from the caller's own parameters? */
function isCallerSupplied(arg: string, params: string[]): boolean {
  // `msg.sender` is the caller. It is not derived by the contract, it *is* the
  // caller's own address, so an event carrying it is still carrying the caller's
  // word. Getting this wrong lets a fully self-authored event pass as evidence.
  if (/\bmsg\.sender\b|\b_msgSender\s*\(\s*\)|\btx\.origin\b/.test(arg)) return true;

  // An argument is caller-supplied when it is exactly one of the parameters, or a
  // member/field of one, and contains no call that would derive a new value.
  const hasCall = /\w+\s*\(/.test(arg);
  if (hasCall) return false;
  // A literal is not caller-supplied, it is fixed by the author.
  if (/^\d+$/.test(arg) || /^(true|false)$/.test(arg) || /^["']/.test(arg)) return false;
  return params.some((p) => {
    const re = new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\.[A-Za-z_]\\w*|\\[[^\\]]*\\])*$`);
    return re.test(arg);
  });
}

function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  // A test contract emits the same events the real one does, for the same reason.
  const NOT_PRODUCT =
    /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;
  const emits = target.files
    .filter((f) => !NOT_PRODUCT.test(f.path))
    .flatMap((f) => collectEmits(f.text, f.path));

  for (const e of emits) {
    if (e.args.length === 0) continue;

    const supplied = e.args.filter((a) => isCallerSupplied(a, e.functionParams));
    if (supplied.length === 0) continue;

    if (supplied.length === e.args.length) {
      // CANNOT_CHECK, not FINDING, and the first run against unfamiliar targets is
      // why. On safe-smart-account this branch reported fifteen findings, every one
      // of them an event like `AddedOwner` or `ChangedThreshold` whose fields are
      // parameters by nature. Every event is authored by its emitter; that is what
      // an event is. Reporting it as a defect is not the target contradicting
      // itself, which is the rule this harness holds itself to.
      //
      // What made the Voicescape case real was off-chain: the platform's trust score
      // read that record as evidence. Nothing in the source says which records are
      // read, so the honest verdict is the one that names the observation and the
      // missing half. A record nobody consumes is not a defect.
      rows.push({
        probe: "E",
        surface: `emit ${e.event} (${e.args.length}/${e.args.length} from the caller)`,
        verdict: "CANNOT_CHECK",
        differsFrom: "an event that reports something the contract itself established",
        evidence: [
          {
            kind: "source",
            location: `${e.file}:${e.line}`,
            quote: `emit ${e.event}(${e.args.join(", ")})`,
          },
        ],
        note: `every field of ${e.event} comes from the caller${e.inFunction ? ` in ${e.inFunction}` : ""}, so the record carries nothing the contract established; whether that is a defect depends on whether anything reads it as evidence, which the source does not say`,
      });
    } else {
      rows.push({
        probe: "E",
        surface: `emit ${e.event} (${supplied.length}/${e.args.length} from the caller)`,
        verdict: "OK",
        evidence: [
          {
            kind: "source",
            location: `${e.file}:${e.line}`,
            quote: `emit ${e.event}(${e.args.join(", ")})`,
          },
        ],
        note: `${e.args.length - supplied.length} of ${e.args.length} fields are derived by the contract, so the record carries something the caller did not write`,
      });
    }
  }

  return rows;
}

export const probeE: Probe = {
  id: "E",
  question: "which records that reputation leans on can be authored from outside?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
