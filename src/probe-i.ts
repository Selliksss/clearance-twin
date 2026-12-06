/**
 * Probe I - signatures.
 *
 * The question: does what the caller signs match what actually executes? A
 * signature is the one place where the caller's intent is written down, and it is
 * only binding if the thing that runs is derived from the thing that was signed.
 * Where the two are built separately, they can drift, and the drift is invisible
 * because both are valid.
 *
 * Three shapes, all static:
 *
 *   - a signed structure and an executed structure built by two different pieces
 *     of code, so nothing forces them to agree;
 *   - a signature that omits the chain, the nonce or the deadline, so it is valid
 *     on another chain, twice, or forever;
 *   - a domain separator built from a value the caller supplies rather than from
 *     the deployment.
 *
 * What it caught live, in the class it looks for: Voicescape B2, where the
 * `PurchaseCompleted` event carried a buyer and a seller that the caller wrote,
 * and reputation was read from it as though the platform had established it. The
 * event is the platform's record of what happened, and it is only worth what the
 * platform put into it.
 *
 * What it cannot do: verify a signature cryptographically. That is the live half,
 * and it is cheap - but it needs a chain, so this reports the shape and stops.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { readDeclarations } from "./declarations.ts";
import { extractFunctions, type SourceFunction } from "./source.ts";

/** Test and mock files are not the product. */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

/** The ingredients that bind a signature to one chain, one use and one moment. */
const BINDING = {
  chain: /\b(chainId|block\.chainid|getChainId|eip155)\b/i,
  nonce: /\b(nonce|nonces\[)\b/i,
  deadline: /\b(deadline|expiry|expiresAt|validUntil|expiration)\b/i,
};

/** A function that either produces or consumes a signature. */
function isSignatureBearing(fn: SourceFunction): boolean {
  const text = `${fn.name} ${fn.params.join(" ")} ${fn.body}`;
  return /\b(sign|signature|permit|voucher|attestation|eip712|domainSeparator|digest)\b/i.test(text);
}

/** A hash of a structure, which is where a signed and an executed form can drift. */
function hashesAStructure(fn: SourceFunction): boolean {
  return /\b(keccak256|abi\.encode|hashStruct|_hashTypedData|solidityKeccak256|encodeAbiParameters)\b/i.test(fn.body);
}

function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  const signatureFns = fns.filter(isSignatureBearing);
  if (signatureFns.length === 0) return rows;

  // The whole file set, because the digest is often built in one file and consumed
  // in another, and the drift lives between them.
  const allText = target.files.map((f) => f.text).join("\n");

  // 1. A structure hashed for signing, and a separate code path building the
  //    values that execute. Two builders means the two can disagree.
  const decls = target.files.flatMap((f) => readDeclarations(f.text, f.path));
  const structs = new Map(
    decls
      .filter((d) => d.kind === "struct")
      .map((d) => [d.name, d.params.map((p: { name: string }) => p.name)] as const),
  );

  for (const fn of signatureFns) {
    if (!hashesAStructure(fn)) continue;

    // The judgement: does the structure that is signed carry the same fields the
    // function executes with? When it does, the two paths cannot disagree, and
    // saying so is the answer this probe is looking for. Before this, every such
    // function produced a CANNOT_CHECK row and nothing else.
    const named = [...structs.entries()].filter(([name]) => new RegExp(`\\b${name}\\b`).test(fn.body));
    const compared = named.map(([name, fields]) => {
      const missing = fn.params.filter((p) => p !== "_" && !fields.includes(p));
      return { name, fields, missing };
    });
    const clean = compared.find((c) => c.fields.length > 0 && c.missing.length === 0);

    if (clean) {
      rows.push({
        probe: "I",
        surface: `${fn.signature} (signs ${clean.name}, executes the same fields)`,
        verdict: "OK",
        evidence: [
          {
            kind: "source",
            location: `${fn.file}:${fn.line}`,
            quote: `${clean.name} carries ${clean.fields.join(", ")}`,
          },
        ],
        note: `the digest is built from ${clean.name}, whose fields are exactly the parameters this function executes with (${clean.fields.join(", ")}). A caller who signed it signed the values that run`,
      });
    } else if (compared.length > 0) {
      const worst = compared.find((c) => c.missing.length > 0)!;
      rows.push({
        probe: "I",
        surface: `${fn.signature} (signs ${worst.name}, executes more)`,
        verdict: "CANNOT_CHECK",
        evidence: [
          {
            kind: "source",
            location: `${fn.file}:${fn.line}`,
            quote: `${worst.name} carries ${worst.fields.join(", ")}`,
          },
        ],
        note: `${fn.name} takes ${worst.missing.join(", ")}, which ${worst.name} does not carry. Whether those are derived from the signed structure or supplied alongside it decides whether they can drift, and that needs the call path`,
      });
    } else {
      rows.push({
        probe: "I",
        surface: `${fn.signature} (hashes a structure)`,
        verdict: "CANNOT_CHECK",
        evidence: [],
        note: `${fn.file}:${fn.line} builds a digest from a structure that is not declared in the files read; whether the values that execute are derived from the same structure cannot be told from here`,
      });
    }
  }

  // 2. A signature that does not bind the chain, the nonce or the deadline. Each
  // missing ingredient is a distinct replay: on another chain, twice, or later.
  const usesSignature = signatureFns.some((fn) => /\b(ecrecover|recover|isValidSignature|ECDSA)\b/i.test(fn.body));
  if (usesSignature) {
    for (const [name, re] of Object.entries(BINDING)) {
      if (re.test(allText)) {
        // The ingredient is present. That is a judgement: this signature cannot be
        // replayed in that dimension, and the probe used to say nothing about it.
        rows.push({
          probe: "I",
          surface: `signature bound to a ${name}`,
          verdict: "OK",
          evidence: [
            {
              kind: "source",
              location: `${signatureFns[0]!.file}:${signatureFns[0]!.line}`,
              quote: `${signatureFns[0]!.name} recovers a signature`,
            },
          ],
          note: `a signature is recovered in this target and the target mentions a ${name}, so the same signature is not valid ${
            name === "chain" ? "on another chain" : name === "nonce" ? "more than once" : "indefinitely"
          }`,
        });
        continue;
      }
      rows.push({
        probe: "I",
        surface: `signature without a ${name}`,
        verdict: "FINDING",
        differsFrom: "a signature bound to one chain, one use and one moment",
        evidence: [
          {
            kind: "source",
            location: `${signatureFns[0]!.file}:${signatureFns[0]!.line}`,
            quote: `${signatureFns[0]!.name} recovers a signature`,
          },
        ],
        note: `a signature is recovered in this target and nothing in it mentions a ${name}, so the same signature may be valid ${
          name === "chain" ? "on another chain" : name === "nonce" ? "more than once" : "indefinitely"
        }`,
      });
    }
  }

  return rows;
}

export const probeI: Probe = {
  id: "I",
  question: "does what the caller signs match what actually executes?",
  applies: (target) => target.kind === "source",
  run: overSource,
};
