/**
 * Probe B - checked, or declared?
 *
 * The question: which properties does the platform present as established fact,
 * and who actually sets them? (SPEC-probes, "Зонд 2".)
 *
 * The static half of the answer, which needs no live target and no model: a field
 * whose value the caller supplies on the way in, and which the same surface hands
 * back as a description of that caller. A self-declared property is not evidence
 * about the thing it describes, and if anything downstream trusts it, that is the
 * finding.
 *
 * What it caught live: Voicescape B1, where the `human`/`agent` label was an enum
 * the caller chose, and the mandatory disclosure hung off that same choice. A
 * script registered a page as `human` and walked past the disclosure.
 *
 * What this cannot do: decide whether the platform *relies* on the value. That
 * needs the live target and is reported as CANNOT_CHECK rather than assumed.
 */
import type { Row, FieldRef, LiveQuestion } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { extractFunctions } from "./source.ts";

/**
 * Names that describe the *entity*, not the *request*. When one of these appears
 * on the way in, the caller is asserting something about itself.
 */
const SELF_DESCRIPTIVE = [
  "human",
  "is_human",
  "isHuman",
  "agent",
  "is_agent",
  "isAgent",
  "verified",
  "is_verified",
  "isVerified",
  "trusted",
  "is_trusted",
  "trust_level",
  "trustLevel",
  "reputation",
  "score",
  "rating",
  "role",
  "owner",
  "operator",
  "author",
  "creator",
  "issuer",
  "attester",
  "status",
  "state",
  "active",
  "enabled",
  "label",
  "kind",
  "category",
  "account_type",
  "accountType",
  "entity_type",
  "entityType",
];

/** Where a value came from, as far as a static read can tell. */
function sideOf(f: FieldRef): "request" | "response" | "unknown" {
  if (f.location.includes(".requestBody.")) return "request";
  if (f.location.includes(".responses.")) return "response";
  if (f.location.includes(".parameters[")) return "request";
  return "unknown";
}

/**
 * Files that are not the product.
 *
 * A mock declares the same properties the real contract does, so without this the
 * first run against an unfamiliar repository reports `MockERC20Permit` and
 * `MaliciousReentrantExact` as though they were the shipped code.
 */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

/** A function that only reads cannot be the one that trusts a declared value. */
const READ_ONLY = /\b(get|view|preview|quote|estimate|simulate|balanceOf|allowance|is[A-Z]|has[A-Z])\b/;

/** Is this field part of what identifies the caller? */
function isSelfDescriptive(name: string): boolean {
  const n = name.toLowerCase();
  return SELF_DESCRIPTIVE.some((s) => s.toLowerCase() === n);
}

function overSpec(target: Extract<Target, { kind: "openapi" }>): Row[] {
  const rows: Row[] = [];

  for (const [name, refs] of target.surface.fieldsByName) {
    if (!isSelfDescriptive(name)) continue;

    const incoming = refs.filter((r) => sideOf(r) === "request");
    const outgoing = refs.filter((r) => sideOf(r) === "response");

    if (incoming.length === 0) continue;

    if (outgoing.length === 0) {
      // Supplied by the caller, and this surface never reports it back. That is
      // the safe shape, but it is worth naming so the reader knows it was looked at.
      rows.push({
        probe: "B",
        surface: `${name} (in: ${incoming.map((r) => r.operation).join(", ")})`,
        verdict: "OK",
        evidence: [
          {
            kind: "source",
            location: incoming[0]!.location,
            quote: `declared by the caller, never returned by this surface`,
          },
        ],
        note: "self-declared on the way in, and not echoed back as a fact",
      });
      continue;
    }

    // The same name goes in from the caller and comes back as a description.
    rows.push({
      probe: "B",
      surface: `${name} (${incoming[0]!.operation} -> ${outgoing[0]!.operation})`,
      verdict: "FINDING",
      differsFrom: `${outgoing[0]!.operation} treats it as a property of the entity`,
      evidence: [
        {
          kind: "source",
          location: incoming[0]!.location,
          quote: `${name} is supplied by the caller`,
        },
        {
          kind: "source",
          location: outgoing[0]!.location,
          quote: `${name} is returned as a description`,
        },
      ],
      note: `a caller sets ${name} about itself and the surface reports it back as fact; whether anything trusts it needs the live target`,
    });
  }

  return rows;
}

/**
 * Over source: find a parameter that a function both takes and reads back as a
 * property of the thing it names. The strong case is a write whose only guard is
 * the caller's own claim.
 */
function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  const fns = target.files.flatMap((f) => extractFunctions(f.text, f.path));

  // The check that clears a parameter is often not in the function that takes it.
  //
  // B looked only at the body of the function that declares the parameter, so a
  // property established by the contract around it read as unverified. On three real
  // repositories that was 27 of its 28 rows, all saying the same thing. A property
  // the contract verifies anywhere is not a property the caller decides.
  const guardsByContract = new Map<string, typeof fns>();
  for (const fn of fns) {
    const key = fn.contract ?? "";
    const list = guardsByContract.get(key);
    if (list) list.push(fn);
    else guardsByContract.set(key, [fn]);
  }

  /**
   * Does the contract verify this parameter anywhere?
   *
   * Two things count. A guard in any function of the same contract that mentions the
   * parameter and compares it to something the caller does not control. And a
   * signature recovery over the function's parameters, because a parameter that is
   * covered by a recovered signature is established by the signer and not by the
   * caller who relays it.
   */
  const verifiedElsewhere = (fn: { contract?: string; file: string }, param: string): string | null => {
    const esc = param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const word = new RegExp(`\\b${esc}\\b`);
    const contract = guardsByContract.get(fn.contract ?? "") ?? [];

    for (const other of contract) {
      if (other.file !== fn.file) continue;
      for (const g of other.guards) {
        if (!word.test(g.expression)) continue;
        if (/[=!<>]=|==|!=|>=|<=|>\s*\d|<\s*\d/.test(g.expression) || /msg\.sender|caller/.test(g.expression)) {
          return `${other.name} guards it at ${other.file}:${g.line}`;
        }
      }
    }

    // A recovered signature is a stronger statement than a guard: the value is bound
    // to a key the caller does not hold.
    for (const other of contract) {
      if (/\b(ecrecover|recover|_verify|isValidSignature|permit)\b/i.test(other.body)) {
        if (word.test(other.body) || /typehash|structhash/i.test(other.body)) {
          return `${other.name} recovers a signature over it at ${other.file}:${other.line}`;
        }
      }
    }

    return null;
  };

  /**
   * The storage field a parameter ends up in, if it is stored.
   *
   * `agents[msg.sender] = Agent({wallet: msg.sender, human: human, spent: 0})` puts
   * `human` in a field of the same name; `limits[msg.sender] = newLimit` puts the
   * parameter in a field with a different one. Falls back to the parameter's own
   * name, which is the common case and the wrong answer only when it is wrong in the
   * safe direction - a field that does not exist finds no reader, and no reader means
   * no question rather than a wrong one.
   */
  const fieldFor = (fn: { body: string }, param: string): string => {
    const esc = param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const named = new RegExp(`(?:\\.|\\b)([A-Za-z_]\\w*)\\s*[:=]\\s*${esc}\\b`).exec(fn.body);
    return named?.[1] ?? param;
  };

  /**
   * The contract's own reader for a field, if it has one.
   *
   * A setter that stores what the caller declared is half the shape. The other half is
   * a surface that hands the value back as a fact about the caller, and it is the pair
   * that a run can exercise: declare, then ask the contract what it thinks. The reader
   * has to take one address, because that is the only thing a stranger can be asked
   * about.
   */
  const readerFor = (fn: { contract?: string; file: string; name: string }, field: string) => {
    const contract = guardsByContract.get(fn.contract ?? "") ?? [];
    const reads = new RegExp(`\\.${field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    for (const other of contract) {
      if (other.file !== fn.file || other.name === fn.name) continue;
      // paramTypes is keyed by parameter name, not by position.
      if (other.params.length !== 1 || other.paramTypes?.[other.params[0]!] !== "address") continue;
      if (reads.test(other.body)) return other;
    }
    return null;
  };

  /**
   * A value to supply that a stranger can recognise afterwards, or null.
   *
   * Booleans only, for now, and the restriction is deliberate. The run compares what
   * the contract answered against what it was given, and `true` appearing in a read is
   * strong. A number is not: `1` appears inside `10`, `100` and `0x1`, so a marker of
   * `1` would report a finding wherever the read happened to contain the digit, which
   * is the false-positive class this whole harness exists to refuse.
   */
  const markerFor = (type: string | undefined): string | null => (type === "bool" ? "true" : null);

  /**
   * Phrase the question the static read cannot answer, so a run can.
   *
   * Returns nothing when any part of the shape is missing - an unknown contract, a
   * parameter that is not a boolean, no reader - because a half-formed question run
   * against a chain produces an answer about something else.
   */
  const liveQuestionFor = (
    fn: {
      contract?: string;
      file: string;
      name: string;
      signature: string;
      params: string[];
      paramTypes?: Record<string, string>;
      body: string;
    },
    param: string,
  ): LiveQuestion | undefined => {
    if (!fn.contract || !fn.paramTypes) return undefined;
    const reader = readerFor(fn, fieldFor(fn, param));
    if (!reader) return undefined;

    // The types are keyed by name, so the order comes from `params` and a parameter
    // left unnamed has no type at all. That is a reason to ask nothing rather than to
    // guess a value, because a call with the wrong arguments answers about a different
    // function.
    const args: string[] = [];
    for (const p of fn.params) {
      const t = fn.paramTypes[p];
      if (t === "bool") args.push("true");
      else if (t === "address") args.push("{stranger}");
      else if (t === "string" || t === "bytes") args.push("");
      else if (/^u?int(8|16|32|64|128|256)?$/.test(t ?? "")) args.push("1");
      else return undefined;
    }

    const marker = markerFor(fn.paramTypes[param]);
    if (!marker) return undefined;

    return {
      file: fn.file,
      contract: fn.contract,
      claim: `a stranger can make the contract report ${param} as ${marker} about itself`,
      call: { signature: fn.signature, args },
      observe: { signature: reader.signature, args: ["{stranger}"] },
      expected: marker,
    };
  };

  for (const fn of fns) {
    if (NOT_PRODUCT.test(fn.file)) continue;
    // A getter that takes `owner` and returns a balance is not a self-declaration.
    // Without this the probe reports every ERC-20 read as a finding.
    if (READ_ONLY.test(fn.name)) continue;

    for (const param of fn.params) {
      if (!isSelfDescriptive(param)) continue;

      // Is the parameter ever checked against anything other than itself?
      const guardsOnParam = fn.guards.filter((g) =>
        new RegExp(`\\b${param.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(g.expression),
      );
      const selfReferential = guardsOnParam.filter((g) => {
        const e = g.expression;
        // A guard that compares the parameter to a literal, or to another value
        // that is not itself, is a real check. A guard that only tests it for
        // presence is not.
        return /[=!<>]=|==|!=|>=|<=|>\s*\d|<\s*\d/.test(e) || /msg\.sender|caller|owner/.test(e);
      });

      if (selfReferential.length > 0) {
        rows.push({
          probe: "B",
          surface: `${fn.signature} (${param})`,
          verdict: "OK",
          evidence: [
            {
              kind: "source",
              location: `${fn.file}:${selfReferential[0]!.line}`,
              quote: selfReferential[0]!.expression,
            },
          ],
          note: `${param} is compared against a value the caller does not control`,
        });
        continue;
      }

      const elsewhere = verifiedElsewhere(fn, param);
      if (elsewhere) {
        rows.push({
          probe: "B",
          surface: `${fn.signature} (${param})`,
          verdict: "OK",
          evidence: [{ kind: "source", location: `${fn.file}:${fn.line}`, quote: `${fn.name} takes ${param}` }],
          note: `${param} is supplied by the caller here, but the contract does not treat it as a claim: ${elsewhere}`,
        });
        continue;
      }

      if (guardsOnParam.length === 0) {
        // "Used unchecked" is true of almost every parameter in every function, so on
        // its own it establishes nothing. What would make it a finding is evidence
        // that something downstream *trusts* the value, and that is a question about
        // the live target. Reported as a lead.
        rows.push({
          probe: "B",
          surface: `${fn.signature} (${param})`,
          verdict: "CANNOT_CHECK",
          evidence: [
            {
              kind: "source",
              location: `${fn.file}:${fn.line}`,
              quote: `${fn.name} takes ${param} and applies no guard to it`,
            },
          ],
          note: `${param} is supplied by the caller, no check in this function or elsewhere in the contract compares it to a value the caller does not control; whether anything downstream treats it as a fact needs the live target`,
          live: liveQuestionFor(fn, param),
        });
      } else {
        rows.push({
          probe: "B",
          surface: `${fn.signature} (${param})`,
          verdict: "CANNOT_CHECK",
          evidence: [
            {
              kind: "source",
              location: `${fn.file}:${guardsOnParam[0]!.line}`,
              quote: guardsOnParam[0]!.expression,
            },
          ],
          note: `${param} is checked for presence only, so the caller still decides what it says; whether the surface then presents it as established fact needs the live target`,
        });
      }
    }
  }

  return rows;
}

export const probeB: Probe = {
  id: "B",
  question: "which properties are presented as established fact, and who sets them?",
  applies: () => true,
  run: (target) => (target.kind === "openapi" ? overSpec(target) : overSource(target)),
};
