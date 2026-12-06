/**
 * The vocabulary of the harness.
 *
 * Every verdict in the output is one of four, and three of them carry evidence.
 * A finding with no evidence is not printed: that rule is the product, not a
 * formatting choice. See SPEC.md §2 and §5.
 */

/** Where a claim came from. One of these must accompany any verdict but CANNOT_CHECK. */
export type Evidence =
  | { kind: "source"; location: string; quote: string }
  | { kind: "tx"; hash: string; note?: string }
  | { kind: "api"; request: string; response: string; field?: string };

export type Verdict = "FINDING" | "OK" | "CANNOT_CHECK";

/**
 * A question the static read cannot answer, phrased so that a run can.
 *
 * Probes end rows with "needs the live target" and stop there - thirteen times, in
 * this source tree. This is that sentence made executable: the contract to deploy,
 * the call to make as an account the contract has never seen, and the read that
 * settles it. The answer comes back as Evidence of kind "tx", which the vocabulary
 * has had room for since the beginning and which nothing has ever produced.
 */
export interface LiveQuestion {
  /** The file the contract is declared in, as a path the compiler can take. */
  file: string;
  /** The contract to deploy, by name. Empty when the target is already deployed. */
  contract: string;
  /** What a run that succeeds would prove, in one line. */
  claim: string;
  /** Made as a stranger. `{stranger}` is replaced by that account's address. */
  call: { signature: string; args: string[] };
  /** The read that settles a question about a value the caller supplied. */
  observe?: { signature: string; args: string[] };
  /** The value that read must return for the claim to hold. */
  expected?: string;
  /**
   * The question is about money leaving the target, not about a value coming back.
   *
   * The run puts value into the target, calls it as a stranger with the stranger
   * named as the payee, and compares the stranger's balance before and after. A
   * finding is a balance that grew, and it carries the transaction it grew in.
   */
  value?: {
    /** What the run puts into the target first, in wei. */
    fundWei: string;
    /**
     * Set when the target is a real deployment rather than the source.
     *
     * A real contract is reached by forking the chain it lives on at a block, and
     * calling it there. Nothing is compiled and nothing is deployed, because the
     * flaw in a deployed contract usually depends on the state around it, and a fresh
     * deployment reproduces neither.
     */
    fork?: { rpc: string; block: number; address: string };
  };
}

/** One row of the report. */
export interface Row {
  /** "A" through "E". */
  probe: string;
  /** What was examined, e.g. "POST /refund (payer)". */
  surface: string;
  verdict: Verdict;
  /** Required for FINDING and OK. Absent only for CANNOT_CHECK. */
  evidence: Evidence[];
  /** For a FINDING: the sibling it differs from. Required by SPEC §5 rule 1. */
  differsFrom?: string;
  /** One line, plain. What a reader should take away. */
  note: string;
  /**
   * Set when the static read could not settle the row and a run can. Only meaningful
   * on a CANNOT_CHECK: a row that already has a verdict has no question left.
   */
  live?: LiveQuestion;
}

/** A field as it appears in one operation, with whatever constraint it states. */
export interface FieldRef {
  /** The field name, e.g. "payer". */
  name: string;
  /** The operation it belongs to, e.g. "POST /refund". */
  operation: string;
  /** A stable locator, e.g. "spec:paths./refund.post.requestBody...". */
  location: string;
  /** The declared type, when stated. */
  type?: string;
  /** Constraints as written: pattern, minLength, enum, const, and so on. */
  constraints: Record<string, unknown>;
  /** True when the field is required by the schema. */
  required: boolean;
  /** Free text a human wrote next to it, which often names the guarantee. */
  description?: string;
}

/** A machine-readable surface the probes can read. */
export interface Surface {
  /** Where it came from, for the evidence line. */
  origin: string;
  /** "openapi" for now; "abi" and "source" are planned. */
  kind: "openapi";
  /** Every field, keyed by field name, with every operation it appears in. */
  fieldsByName: Map<string, FieldRef[]>;
}

/** The constraints that, when present on one sibling and absent on the other, matter. */
export const CONSTRAINT_KEYS = [
  "pattern",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "enum",
  "const",
  "multipleOf",
  "format",
  "minItems",
  "maxItems",
] as const;
