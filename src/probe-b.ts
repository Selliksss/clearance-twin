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
import type { Row, FieldRef } from "./types.ts";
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
