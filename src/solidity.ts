/**
 * Read Solidity with a parser instead of a regular expression.
 *
 * The regex reader in `source.ts` works on shape and nothing else. Running the
 * harness against repositories nobody had read showed what that costs: a guard in a
 * base contract was invisible, `transfer` and `swap` were paired because they shared
 * a word, and a `uint` parameter was compared against an `address` one. Every one of
 * those is a thing a parser knows for free and a regex cannot know at all.
 *
 * This produces the same `SourceFunction` shape the probes already consume, with
 * four fields filled in that only a parse can supply: the contract a function
 * belongs to, the contracts it inherits, the type of each parameter, and the
 * modifiers applied to it. The probes decide what to do with them; the reader's job
 * is to stop guessing.
 *
 * Solidity only. Rust, TypeScript, Move, Cairo and Vyper are still read by
 * `source.ts`, and SPEC.md says so rather than implying otherwise.
 */
import { parse } from "@solidity-parser/parser";
import type { Guard, SourceFunction } from "./source.ts";

/** A contract as the file declares it, with what it inherits. */
export interface SolidityContract {
  name: string;
  /** Direct bases, as written. */
  bases: string[];
  /** Contracts declared in the same file, so a base can be resolved. */
  functions: SourceFunction[];
}

interface AnyNode {
  type: string;
  [k: string]: unknown;
}

/** Walk every node in a subtree, depth first. */
function walk(node: unknown, visit: (n: AnyNode) => void): void {
  if (Array.isArray(node)) {
    for (const n of node) walk(n, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  const n = node as AnyNode;
  if (typeof n.type === "string") visit(n);
  for (const key of Object.keys(n)) {
    if (key === "loc" || key === "range") continue;
    walk(n[key], visit);
  }
}

/**
 * The declared type of a parameter or variable.
 *
 * The parse reports an elementary type as a `name`, a user-defined one as a
 * `namePath`, and an array as a base type wrapped in a count of brackets. Reading
 * `name` alone returned the node kind, `UserDefinedTypeName`, for anything the file
 * declares itself, which made `Enum.Operation` and `Enum.Operation` look like two
 * different types and reported twelve Safe guards as drifting from their interface.
 */
export function typeNameOf(p: AnyNode): string {
  const t = p.typeName as AnyNode | undefined;
  if (!t) return "unknown";
  switch (t.type) {
    case "ElementaryTypeName":
      return typeof t.name === "string" ? t.name : "unknown";
    case "UserDefinedTypeName":
      return typeof t.namePath === "string"
        ? t.namePath
        : typeof t.name === "string"
          ? t.name
          : "unknown";
    case "ArrayTypeName": {
      const base = typeNameOf({ type: "param", typeName: t.baseTypeName } as AnyNode);
      return `${base}[]`;
    }
    case "Mapping":
      return "mapping";
    case "FunctionTypeName":
      return "function";
    default:
      return typeof t.name === "string" ? t.name : (t.type ?? "unknown");
  }
}

/**
 * Guards written in a body, with the expression as it appears.
 *
 * A parse gives `require(x > 0, "msg")` as a FunctionCall whose first argument is
 * the condition, which is the same string the regex reader produced by hand. The
 * difference is that the parse cannot mistake a commented-out require for one, or a
 * require inside a string literal for one.
 */
function guardsIn(body: unknown, text: string, inModifier = false): Guard[] {
  const guards: Guard[] = [];

  walk(body, (n) => {
    // The parser reports positions in `range` and lines in `loc`; `loc` carries no
    // byte offset, and reading one from it produced a body of length one and thirteen
    // failing tests before it was noticed.
    const loc = n.loc as { start?: { line?: number } } | undefined;
    const line = loc?.start?.line ?? 1;

    if (n.type === "FunctionCall") {
      const callee = n.expression as AnyNode | undefined;
      const name = callee && typeof callee.name === "string" ? callee.name : undefined;
      if (name === "require" || name === "assert") {
        const args = (n.arguments as AnyNode[] | undefined) ?? [];
        const first = args[0];
        const expr = exprToString(first);
        // The second argument is the message, when it is a literal. It is the rule
        // the project states about itself, quoted at the point of enforcement.
        const second = args[1];
        const message =
          second && second.type === "StringLiteral" && typeof second.value === "string"
            ? second.value
            : undefined;
        guards.push({ kind: name, expression: expr, line, message });
      }
    }

    if (n.type === "RevertStatement" || (n.type === "FunctionCall" && (n.expression as AnyNode)?.name === "revert")) {
      guards.push({ kind: "revert", expression: "revert", line });
    }

    // A guard written as a conditional.
    //
    // This was missing entirely, and it is the form the pre-0.5 corpus is written in.
    // `if (msg.sender != owner) throw;` is a check with no `require` in it, and
    // `modifier onlyowner { if (msg.sender == creator) _; }` is a check expressed by
    // running the body only when the condition holds. Neither produced a guard, so a
    // contract guarded that way looked unguarded from end to end - which is why Rubixi's
    // wrong-constructor bug and the Parity wallet library's `initMultiowned` were both
    // missed by probes whose question was exactly about them.
    //
    // Accepted only when the conditional actually refuses something: the consequent has
    // to contain a `throw`, a `revert`, or the modifier placeholder `_`. An `if` in the
    // middle of ordinary logic is not a guard, and treating every one as a guard would
    // make the probes shout on correct code.
    if (n.type === "IfStatement") {
      const cond = n.condition as AnyNode | undefined;
      // Inside a modifier every conditional is part of the guard: a modifier exists to
      // refuse, and the placeholder `_` is not a node this reader can look for, so
      // `modifier onlyowner { if (msg.sender == creator) _; }` has nothing else to
      // recognise. Inside a function the conditional has to actually refuse something,
      // or every branch of ordinary logic becomes a guard.
      let refuses = inModifier;
      if (!refuses) {
        walk(n, (inner) => {
          const t = inner.type;
          if (t === "ThrowStatement" || t === "RevertStatement" || t === "PlaceholderStatement") refuses = true;
          if (t === "FunctionCall" && (inner.expression as AnyNode)?.name === "revert") refuses = true;
        });
      }
      if (cond && refuses) {
        const expr = exprToString(cond);
        if (expr) guards.push({ kind: "if", expression: expr, line });
      }
    }
  });

  return guards;
}

/**
 * A guard's condition back to text, so a row can quote it and match it by name.
 *
 * The first version read `a == b` and nothing else, which meant a guard written any other
 * way produced an empty string and was dropped. `if (!_isReceiverSide(msg.sender, config))
 * revert NotAuthorizedToRefund();` is a check on `config`, and the probe reported
 * `refund` as unguarded on x402 and called it a defect - a false positive on code that
 * checks, because the checker could not spell what it was looking at.
 *
 * A guard is a condition, and a condition can be a call, a negation, an index, a cast or
 * any combination of them. This walks the ones that occur in practice.
 */
function exprToString(n: AnyNode | undefined): string {
  if (!n || typeof n !== "object") return "";
  switch (n.type) {
    case "Identifier":
      return typeof n.name === "string" ? n.name : "";
    case "MemberAccess":
      return `${exprToString(n.expression as AnyNode)}.${String(n.memberName ?? "")}`;
    case "IndexAccess":
      return `${exprToString(n.base as AnyNode)}[${exprToString(n.index as AnyNode)}]`;
    case "NumberLiteral":
      return String(n.number ?? "");
    case "StringLiteral":
      return typeof n.value === "string" ? n.value : "";
    case "BooleanLiteral":
    case "HexLiteral":
      return String(n.value ?? "");
    case "BinaryOperation":
      return `${exprToString(n.left as AnyNode)} ${String(n.operator ?? "")} ${exprToString(n.right as AnyNode)}`.trim();
    case "UnaryOperation":
      return `${String(n.operator ?? "")}${exprToString(n.subExpression as AnyNode)}`;
    case "FunctionCall": {
      const callee = exprToString(n.expression as AnyNode);
      const args = ((n.arguments as AnyNode[] | undefined) ?? []).map((a) => exprToString(a)).join(", ");
      return `${callee}(${args})`;
    }
    case "NameValueExpression":
      return exprToString(n.expression as AnyNode);
    case "TupleExpression":
      return ((n.components as AnyNode[] | undefined) ?? []).map((c) => exprToString(c)).join(", ");
    case "Conditional":
      return exprToString(n.condition as AnyNode);
    default:
      return typeof n.name === "string" ? n.name : "";
  }
}

/**
 * Parse one Solidity file into functions, contracts and inheritance.
 *
 * Throws only on a file the parser cannot read at all. A file that fails to parse
 * is not silently skipped: the caller decides, and `extractFunctions` falls back to
 * the regex reader so one unparseable file cannot empty a whole target.
 */
export function readSolidity(text: string, file: string): SolidityContract[] {
  const ast = parse(text, { loc: true, range: true }) as unknown as AnyNode;
  const out: SolidityContract[] = [];

  walk(ast, (n) => {
    if (n.type !== "ContractDefinition") return;
    const name = String(n.name ?? "");
    const bases = ((n.baseContracts as AnyNode[] | undefined) ?? [])
      .map((b) => {
        const base = b.baseName as AnyNode | undefined;
        return base && typeof base.name === "string" ? base.name : "";
      })
      .filter((b) => b.length > 0);

    const functions: SourceFunction[] = [];

    // Modifier bodies, by name. A function marked `onlyOwner` carries the checks in
    // `onlyOwner`, and a reader that does not resolve them sees a function with no
    // guards at all. That is the largest single source of missed guards a parse can
    // close, and it is why this exists.
    const modifierBodies = new Map<string, { guards: Guard[]; body: string }>();
    for (const node of (n.subNodes as AnyNode[] | undefined) ?? []) {
      if (node.type !== "ModifierDefinition") continue;
      const range = node.range as [number, number] | undefined;
      const mbody = range ? text.slice(range[0], range[1] + 1) : "";
      modifierBodies.set(String(node.name ?? ""), {
        guards: guardsIn(node.body, text, true),
        body: mbody,
      });
    }

    for (const node of (n.subNodes as AnyNode[] | undefined) ?? []) {
      if (node.type !== "FunctionDefinition") continue;
      // Offsets live in `range`, lines in `loc`. Using `loc` for both is what made
      // every function body one character long.
      const range = node.range as [number, number] | undefined;
      const loc = node.loc as { start?: { line?: number } } | undefined;
      const start = range?.[0] ?? 0;
      const end = range?.[1] ?? start;
      const bodyText = text.slice(start, end + 1);

      const params = ((node.parameters as AnyNode[] | undefined) ?? []).map((p) =>
        String(p.name ?? "_"),
      );
      const paramTypes: Record<string, string> = {};
      for (const p of (node.parameters as AnyNode[] | undefined) ?? []) {
        const pname = String(p.name ?? "_");
        if (pname) paramTypes[pname] = typeNameOf(p);
      }

      const modifiers = ((node.modifiers as AnyNode[] | undefined) ?? []).map((m) => {
        // The parser reports a modifier invocation's name as a plain string. Reading
        // it as a node yielded an empty list and made every modifier invisible, which
        // is the exact class of miss this parser was added to close.
        const n = m.name;
        if (typeof n === "string") return n;
        if (n && typeof n === "object" && typeof (n as AnyNode).name === "string") {
          return String((n as AnyNode).name);
        }
        return "";
      }).filter((m) => m.length > 0);

      const fname = String(node.name ?? "");
      // A constructor has no name; the slice above still gives it a body, and calling
      // it by an empty name would make every constructor a sibling of every other.
      const types = ((node.parameters as AnyNode[] | undefined) ?? []).map((p) => typeNameOf(p));
      const paramTypeList = types;

      // Resolve the applied modifiers into their own guards. Kept as separate guard
      // entries whose `kind` names the modifier, so a row can quote where the check
      // actually lives instead of attributing it to the function body.
      const applied = modifiers.flatMap((m) => {
        const def = modifierBodies.get(m);
        if (!def) return [];
        return def.guards.map((g) => ({ ...g, kind: `modifier:${m}` }));
      });
      const ownGuards = guardsIn(node.body, text);
      const allGuards = [...ownGuards, ...applied];
      const fullBody = applied.length > 0
        ? `${bodyText}\n/* modifiers applied: ${modifiers.join(", ")} */`
        : bodyText;

      functions.push({
        signature: `${fname}(${types.join(",")})`,
        name: fname,
        file,
        line: loc?.start?.line ?? 1,
        params,
        guards: allGuards,
        body: fullBody,
        contract: name,
        bases,
        paramTypes,
        paramTypeList,
        visibility: typeof node.visibility === "string" ? node.visibility : undefined,
        stateMutability: typeof node.stateMutability === "string" ? node.stateMutability : undefined,
        modifiers,
      });
    }

    out.push({ name, bases, functions });
  });

  return out;
}
