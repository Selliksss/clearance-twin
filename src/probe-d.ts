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
 * Over source: two functions that return the same named value with different
 * declared shapes. The static read is weaker here - it sees a return type, not a
 * return value - so it reports what it can and says what it could not.
 */
function overSource(target: Extract<Target, { kind: "source" }>): Row[] {
  const rows: Row[] = [];
  const fns = target.files.flatMap((f) => extractFunctions(f.text, f.path));

  // A getter pair: same bare stem, different return shape.
  const byStem = new Map<string, typeof fns>();
  for (const fn of fns) {
    const stem = fn.name.replace(/(get|fetch|read|load|query)?_?/i, "").toLowerCase();
    if (stem.length < 3) continue;
    const list = byStem.get(stem);
    if (list) list.push(fn);
    else byStem.set(stem, [fn]);
  }

  for (const [stem, group] of byStem) {
    if (group.length < 2) continue;
    const signatures = new Set(group.map((f) => f.signature.replace(/\s+/g, "")));
    if (signatures.size < 2) continue;

    rows.push({
      probe: "D",
      surface: `${stem} (${group.map((f) => f.name).join(", ")})`,
      verdict: "CANNOT_CHECK",
      evidence: [
        {
          kind: "source",
          location: `${group[0]!.file}:${group[0]!.line}`,
          quote: `${group.map((f) => f.signature).join(" | ")}`,
        },
      ],
      note: `several functions read the same concept through different signatures; whether they can disagree needs the two live calls`,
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
