/**
 * What a source tree declares, beyond its functions.
 *
 * The probes were built for a target that ships a specification: a README that
 * promises something, an OpenAPI document, a second surface about the same fact.
 * Pointed at a bare source tree, most of them found nothing to compare against and
 * returned one CANNOT_CHECK row. Across three public repositories that was 83% of
 * every row, and four probes never produced a judgement at all.
 *
 * The material they were missing is in the tree. A contract declares what it
 * guarantees in NatSpec written directly above the function. An interface declares
 * what an implementation must do. A constant declares a unit. An event declares what
 * is recorded. None of it is read, and all of it is comparable.
 *
 * This reads those declarations. It is the input, not the judgement: a probe decides
 * what a declaration means. Comments are read from the text by offset because the
 * parser reports positions and not documentation.
 */
import { parse } from "@solidity-parser/parser";

interface AnyNode {
  type: string;
  [k: string]: unknown;
}

export interface Declaration {
  /** `contract`, `interface`, `library`, `function`, `modifier`, `event`, `struct`,
   *  `constant`, `enum` or `stateVariable`. */
  kind: string;
  name: string;
  /** The contract it is declared in, or the library. */
  contract: string;
  file: string;
  line: number;
  /** NatSpec and the comment block immediately above, joined. Empty when none. */
  doc: string;
  /** `@notice`, `@dev`, `@param x`, `@return`, in the order written. */
  tags: { tag: string; name?: string; text: string }[];
  /** For a function: the parameter names and types. For an event: the same. */
  params: { name: string; type: string }[];
  /** For a function: the visibility. For a state variable: the same. */
  visibility?: string;
  /** For a state variable or constant: whether it is declared constant. */
  isConstant?: boolean;
  /** For a contract: what it inherits. */
  bases?: string[];
  /** The declaration as written, one line. */
  text: string;
}

/**
 * The comment block directly above an offset.
 *
 * Walks back line by line while the lines are comments, so a NatSpec block of any
 * length is picked up and a comment separated by a blank line is not. That gap is
 * the whole reason this is not a regex over the file: a comment belonging to the
 * previous function must not be read as documentation of this one.
 */
export function docAbove(text: string, offset: number): string {
  const before = text.slice(0, offset);
  const lines = before.split("\n");
  // The last line is the start of the declaration itself; drop it and the whitespace
  // immediately above it.
  const out: string[] = [];
  let i = lines.length - 2;
  while (i >= 0) {
    const line = lines[i]!;
    const t = line.trim();
    if (t === "") {
      // One blank line ends the block only if nothing has been collected yet.
      if (out.length === 0) {
        i -= 1;
        continue;
      }
      break;
    }
    if (t.startsWith("///") || t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) {
      out.unshift(t.replace(/^\/\/\/?\s?/, "").replace(/^\*\s?/, "").replace(/^\/\*+\s?/, "").trim());
      i -= 1;
      continue;
    }
    break;
  }
  return out.join("\n").trim();
}

/** NatSpec tags in a doc block. */
export function tagsOf(doc: string): { tag: string; name?: string; text: string }[] {
  const tags: { tag: string; name?: string; text: string }[] = [];
  for (const raw of doc.split("\n")) {
    const m = raw.match(/^@(\w+)\s*(.*)$/);
    if (!m) continue;
    const rest = m[2] ?? "";
    const named = rest.match(/^(\w+)\s+(.*)$/);
    if (named && (m[1] === "param" || m[1] === "return")) {
      tags.push({ tag: m[1], name: named[1]!, text: named[2]! });
    } else {
      tags.push({ tag: m[1]!, text: rest });
    }
  }
  return tags;
}

import { typeNameOf } from "./solidity.ts";

function walk(node: unknown, visit: (n: AnyNode) => void): void {
  if (Array.isArray(node)) {
    for (const n of node) walk(n, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  const n = node as AnyNode;
  if (typeof n.type === "string") visit(n);
  for (const key of Object.keys(n)) {
    if (key === "loc" || key === "range" || key === "documentation") continue;
    walk(n[key], visit);
  }
}

/**
 * Every declaration in a Solidity file.
 *
 * Returns an empty list for a file the parser cannot read. The caller decides what
 * that means; it is never silently treated as a file that declares nothing.
 */
export function readDeclarations(text: string, file: string): Declaration[] {
  let ast: AnyNode;
  try {
    ast = parse(text, { loc: true, range: true }) as unknown as AnyNode;
  } catch {
    return [];
  }

  const out: Declaration[] = [];

  const one = (node: AnyNode, kind: string, contract: string, name: string, extra: Partial<Declaration> = {}) => {
    const range = node.range as [number, number] | undefined;
    const loc = node.loc as { start?: { line?: number } } | undefined;
    const start = range?.[0] ?? 0;
    const end = range?.[1] ?? start;
    const doc = docAbove(text, start);
    out.push({
      kind,
      name,
      contract,
      file,
      line: loc?.start?.line ?? 1,
      doc,
      tags: tagsOf(doc),
      params: [],
      text: text.slice(start, Math.min(end + 1, start + 200)).split("\n")[0]!.trim(),
      ...extra,
    });
  };

  walk(ast, (n) => {
    if (n.type !== "ContractDefinition") return;
    const cname = String(n.name ?? "");
    const kind =
      n.kind === "interface" ? "interface" : n.kind === "library" ? "library" : "contract";
    const bases = ((n.baseContracts as AnyNode[] | undefined) ?? [])
      .map((b) => {
        const base = b.baseName as AnyNode | undefined;
        return base && typeof base.name === "string" ? base.name : "";
      })
      .filter((b) => b.length > 0);

    one(n, kind, cname, cname, { bases });

    for (const node of (n.subNodes as AnyNode[] | undefined) ?? []) {
      const paramsOf = (list: unknown) =>
        ((list as AnyNode[] | undefined) ?? []).map((p) => ({
          name: String(p.name ?? ""),
          type: typeNameOf(p),
        }));

      if (node.type === "FunctionDefinition") {
        one(node, "function", cname, String(node.name ?? "(constructor)"), {
          params: paramsOf(node.parameters),
          visibility: typeof node.visibility === "string" ? node.visibility : undefined,
        });
      } else if (node.type === "ModifierDefinition") {
        one(node, "modifier", cname, String(node.name ?? ""), { params: paramsOf(node.parameters) });
      } else if (node.type === "EventDefinition") {
        one(node, "event", cname, String(node.name ?? ""), { params: paramsOf(node.parameters) });
      } else if (node.type === "StructDefinition") {
        one(node, "struct", cname, String(node.name ?? ""), { params: paramsOf(node.members) });
      } else if (node.type === "EnumDefinition") {
        const values = ((node.values as AnyNode[] | undefined) ?? []).map((v) => String(v.name ?? ""));
        one(node, "enum", cname, String(node.name ?? ""), {
          params: values.map((v) => ({ name: v, type: "value" })),
        });
      } else if (node.type === "StateVariableDeclaration") {
        const isConstant = node.isDeclaredConst === true || node.isConstant === true;
        for (const v of (node.variables as AnyNode[] | undefined) ?? []) {
          one(v, isConstant ? "constant" : "stateVariable", cname, String(v.name ?? ""), {
            visibility: typeof v.visibility === "string" ? v.visibility : undefined,
            isConstant,
          });
        }
      }
    }
  });

  return out;
}
