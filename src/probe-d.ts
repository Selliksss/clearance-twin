/**
 * Probe D - two tools, one fact.
 *
 * The question: do the platform's own surfaces agree about the same event?
 * (SPEC-probes, "Зонд 4".)
 *
 * The static half: the same field name returned by more than one operation, with
 * a type or a constraint that differs between them. Two surfaces that describe one
 * fact in two shapes will disagree at the edges, and the disagreement is visible
 * without a live call - it is written in the spec.
 *
 * What it caught live: Voicescape, where `verify_tip` and `blockpage_earnings`
 * returned different senders for the same transaction. That needed two live calls;
 * this finds the same class of drift from the document alone.
 *
 * What this cannot do: run the two calls and compare the actual values. That is the
 * live half, and it is reported as CANNOT_CHECK here rather than claimed.
 */
import type { Row, FieldRef } from "./types.ts";
import type { Target } from "./target.ts";
import type { Probe } from "./registry.ts";
import { readDeclarations } from "./declarations.ts";
import { extractFunctions } from "./source.ts";

/** The shape of a field, as far as a static read can tell. */
function shapeOf(f: FieldRef): string {
  const parts: string[] = [];
  if (f.type) parts.push(f.type);
  for (const key of ["pattern", "enum", "const", "format", "minimum", "maximum"] as const) {
    const v = f.constraints[key];
    if (v !== undefined) parts.push(`${key}=${JSON.stringify(v)}`);
  }
  return parts.join(" ") || "untyped";
}

/** Test and mock files, which are not the product. */
const NOT_PRODUCT =
  /(^|\/)(test|tests|mocks?|scripts?|benchmark|fixtures?)(\/|$)|(^|\/)[^/]*[Mm]ock[^/]*$|\.t\.sol$|[Tt]est\.sol$/;

function sideOf(f: FieldRef): "request" | "response" | "unknown" {
  if (f.location.includes(".requestBody.")) return "request";
  if (f.location.includes(".responses.")) return "response";
  if (f.location.includes(".parameters[")) return "request";
  return "unknown";
}

function overSpec(target: Extract<Target, { kind: "openapi" }>): Row[] {
  const rows: Row[] = [];

  for (const [name, refs] of target.surface.fieldsByName) {
    // Only responses: this probe is about what the platform *reports*, not what
    // it accepts. Two request bodies may legitimately differ.
    const outgoing = refs.filter((r) => sideOf(r) === "response");
    if (outgoing.length < 2) continue;

    const operations = new Set(outgoing.map((r) => r.operation));
    if (operations.size < 2) continue;

    const shapes = new Map<string, FieldRef[]>();
    for (const r of outgoing) {
      const s = shapeOf(r);
      const list = shapes.get(s);
      if (list) list.push(r);
      else shapes.set(s, [r]);
    }

    if (shapes.size === 1) {
      rows.push({
        probe: "D",
        surface: `${name} across ${operations.size} operations`,
        verdict: "OK",
        evidence: [
          {
            kind: "source",
            location: outgoing[0]!.location,
            quote: `every operation reports ${name} as ${shapeOf(outgoing[0]!)}`,
          },
        ],
        note: `all ${operations.size} operations describe ${name} the same way`,
      });
      continue;
    }

    // More than one shape for one name: the surfaces disagree about the fact.
    const entries = [...shapes.entries()].sort((a, b) => b[1].length - a[1].length);
    const first = entries[0]!;
    const second = entries[1]!;

    rows.push({
      probe: "D",
      surface: `${name} (${second[1][0]!.operation} vs ${first[1][0]!.operation})`,
      verdict: "FINDING",
      differsFrom: `${first[1][0]!.operation} reports it as ${first[0]}`,
      evidence: [
        {
          kind: "source",
          location: second[1][0]!.location,
          quote: `reported as ${second[0]}`,
        },
        {
          kind: "source",
          location: first[1][0]!.location,
          quote: `reported as ${first[0]}`,
        },
      ],
      note: `one fact, ${shapes.size} shapes: a caller reading both cannot reconcile them without a rule that is nowhere written`,
    });
  }

  return rows;
}

/**
 * Over source: the surfaces a source tree actually has two of.
 *
 * The previous version grouped functions by name stem and reported every group as
 * CANNOT_CHECK, which was every row it produced. It was looking for two readers of
 * one concept and finding only overloads.
 *
 * A source tree has a genuine second surface, and it is the one that matters: an
 * interface declares what a function must accept, and the contract that implements
 * it declares what it does accept. Those two declarations are about the same fact
 * and they are written in two places, which is exactly the shape this probe exists
 * to compare. When they agree the row is OK, which is a judgement. When they differ
 * the row is a FINDING, because a caller who read the interface and a contract that
 * does something else is the drift, stated in the tree, with no live call needed.
 */
function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];

  const decls = target.files.flatMap((f) => readDeclarations(f.text, f.path));
  const fns = target.files
    .flatMap((f) => extractFunctions(f.text, f.path))
    .filter((f) => !NOT_PRODUCT.test(f.file));

  const interfaces = decls.filter((d) => d.kind === "interface");
  const contracts = decls.filter((d) => d.kind === "contract");

  /**
   * The functions a contract declares, by name.
   *
   * A public state variable is a function: the compiler writes the getter for it.
   * `IUniswapV2Factory` declares `allPairs` and `UniswapV2Factory` has it as a public
   * array, so counting only declared functions made the factory look like it failed
   * to implement its own interface.
   */
  const functionsOf = (name: string) => {
    const declared = fns.filter((f) => f.contract === name);
    const getters = decls
      .filter((d) => d.kind === "stateVariable" && d.contract === name && d.visibility === "public")
      .map((d) => ({
        name: d.name,
        params: [] as string[],
        paramTypes: {} as Record<string, string>,
        paramTypeList: [] as string[],
        file: d.file,
        line: d.line,
      }));
    return [...declared, ...getters];
  };

  /**
   * The declared parameter types of a function, in order.
   *
   * Types only, never names. A Solidity interface is free to leave a parameter
   * unnamed, and `setFeeTo(address)` against `setFeeTo(address _feeTo)` is the same
   * function. Comparing names reported the Uniswap factory as drifting from its own
   * interface, which is a false finding, and a false finding is worse than silence.
   */
  const paramsOf = (fn: { params: string[]; paramTypes?: Record<string, string>; paramTypeList?: string[] }) =>
    (fn.paramTypeList ?? fn.params.map((p) => fn.paramTypes?.[p] ?? "?")).join(",");

  const seen = new Set<string>();

  for (const iface of interfaces) {
    const declared = decls.filter((d) => d.kind === "function" && d.contract === iface.name);
    if (declared.length === 0) continue;

    // Who implements this interface.
    //
    // Not by `is IUniswapV2Pair`: a great many contracts never name the interface
    // they satisfy, and looking only at inheritance found no pair at all on three
    // real repositories. A contract implements an interface when it declares the
    // functions the interface declares, which is the relation that actually holds
    // and the one a caller relies on.
    const names = new Set(declared.map((d) => d.name));
    const impls: typeof contracts = [];
    const partial: typeof contracts = [];

    for (const c of contracts) {
      if (c.name === iface.name) continue;
      const mine = functionsOf(c.name).map((f) => f.name);
      if (mine.length === 0) continue;
      const covered = mine.filter((n) => names.has(n)).length;
      if (covered === names.size) {
        impls.push(c);
      } else if (covered >= 3) {
        partial.push(c);
      }
    }

    // A contract that declares some of the interface's functions is not necessarily
    // the implementation of it. `CompatibilityFallbackHandler` declares
    // `checkSignatures` and `checkNSignatures`, which are two different functions
    // from the ones `ISignatureValidator` declares, and pairing them reported an
    // overload as drift. A partial match is named and left unchecked instead.
    for (const c of partial.slice(0, 3)) {
      const key = `partial:${iface.name}->${c.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        probe: "D",
        surface: `${c.name} declares some of ${iface.name}`,
        verdict: "CANNOT_CHECK",
        evidence: [],
        note: `${c.name} at ${c.file}:${c.line} declares ${functionsOf(c.name).filter((f) => names.has(f.name)).length} of the ${names.size} functions in ${iface.name}. It is not the implementation of it, so the two are not compared: an overload and a drift look the same from here`,
      });
    }

    for (const impl of impls) {
      const implemented = functionsOf(impl.name);
      // Every declaration of a name, not the last one. `Safe.sol` declares
      // `checkSignatures` twice: the override that satisfies the interface and a
      // separate overload. Keeping one per name kept the overload, and the interface
      // was reported as drifting from an implementation that matches it exactly.
      const byName = new Map<string, typeof implemented>();
      for (const f of implemented) {
        const list = byName.get(f.name);
        if (list) list.push(f);
        else byName.set(f.name, [f]);
      }

      let matched = 0;
      const drifted: string[] = [];
      const overloads: string[] = [];

      for (const d of declared) {
        const candidates = byName.get(d.name);
        if (!candidates || candidates.length === 0) continue;
        matched += 1;

        // Types only, never names. See paramsOf.
        const wantTypes = d.params.map((p: { name: string; type: string }) => p.type);
        const want = wantTypes.join(",");

        // A matching overload settles it. `Safe.sol` declares `checkSignatures`
        // twice, and the one that satisfies the interface is not the one a
        // last-wins map would keep.
        if (candidates.some((c) => paramsOf(c) === want)) continue;

        // Nothing matches. A candidate with the same number of parameters is a
        // drift: one call, two descriptions, disagreeing. A different number is an
        // overload, which is ordinary and not a disagreement at all. Safe's
        // `simulate(address,bytes)` against a guard's
        // `simulate(address,uint256,bytes,Enum.Operation)` is the second case.
        const sameArity = candidates.find(
          (c) => (c.paramTypeList ?? []).length === wantTypes.length,
        );
        if (!sameArity) {
          overloads.push(`${d.name}: ${candidates.length} overload(s), none taking ${wantTypes.length} argument(s)`);
          continue;
        }

        drifted.push(`${d.name}: interface (${want}) vs implementation (${paramsOf(sameArity)})`);
      }

      if (matched === 0) continue;

      const key = `${iface.name}->${impl.name}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (drifted.length === 0) {
        rows.push({
          probe: "D",
          surface: `${impl.name} implements ${iface.name} (${matched} function(s))`,
          verdict: "OK",
          evidence: [
            {
              kind: "source",
              location: `${iface.file}:${iface.line}`,
              quote: `${impl.name} is ${iface.name}`,
            },
          ],
          note: `every function the interface declares is declared with the same parameter types in the contract that implements it, across ${matched} function(s)${overloads.length > 0 ? `, with ${overloads.length} additional overload(s) that are not part of the interface` : ""}`,
        });
      } else {
        rows.push({
          probe: "D",
          surface: `${impl.name} vs ${iface.name} (${drifted.length} drifted)`,
          verdict: "FINDING",
          differsFrom: `${iface.name} declares one shape, ${impl.name} declares another`,
          evidence: drifted.slice(0, 3).map((d) => ({
            kind: "source" as const,
            location: `${iface.file}:${iface.line}`,
            quote: d,
          })),
          note: `the interface and the implementation describe the same function with the same number of parameters and different types: ${drifted.slice(0, 2).join("; ")}`,
        });
      }
    }
  }

  // The other pair a tree provides: two contracts declaring the same function name
  // with different parameter types. That is one concept read through two shapes.
  const byName = new Map<string, typeof fns>();
  for (const fn of fns) {
    if (!fn.name || fn.name.length < 3) continue;
    const list = byName.get(fn.name);
    if (list) list.push(fn);
    else byName.set(fn.name, [fn]);
  }

  for (const [name, group] of byName) {
    const distinct = new Map<string, typeof group>();
    for (const f of group) {
      const sig = paramsOf(f);
      const list = distinct.get(sig);
      if (list) list.push(f);
      else distinct.set(sig, [f]);
    }
    if (distinct.size < 2) continue;

    // An interface and its implementation are excluded: they are compared above and
    // a match there is agreement rather than drift.
    const ifaceNames = new Set(interfaces.map((i) => i.name));
    const relevant = [...distinct.entries()].filter(([, fs]) =>
      fs.some((f) => !ifaceNames.has(f.contract ?? "")),
    );
    if (relevant.length < 2) continue;

    const key = `name:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);

    rows.push({
      probe: "D",
      surface: `${name} (${relevant.length} shapes)`,
      verdict: "CANNOT_CHECK",
      evidence: [],
      note: `${group.slice(0, 3).map((f) => `${f.name} at ${f.file}:${f.line}`).join("; ")} - one name read through ${relevant.length} parameter shapes; whether they can disagree needs the two live calls`,
    });
  }

  return rows;
}

export const probeD: Probe = {
  id: "D",
  question: "do the platform's own surfaces agree about the same fact?",
  applies: () => true,
  run: (target) => (target.kind === "openapi" ? overSpec(target) : overSource(target)),
};
