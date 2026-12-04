/**
 * Probe A - sibling field.
 *
 * One field, two sibling requests or two sibling functions. Does one describe a
 * constraint that the other does not?
 *
 * This is pure comparison. No model, no chain, no ambiguity, which is why it is
 * built first. See SPEC.md §4, Probe A.
 */
import { type Evidence, type FieldRef, type Row, type Surface } from "./types.ts";

/** Render a constraint set as a short, quotable string. */
function showConstraints(f: FieldRef): string {
  const keys = Object.keys(f.constraints).sort();
  if (keys.length === 0) return "no constraint";
  return keys.map((k) => `${k}=${JSON.stringify(f.constraints[k])}`).join(", ");
}

/** The constraint keys present on one field and not on another. */
function missingOn(a: FieldRef, b: FieldRef): string[] {
  return Object.keys(a.constraints).filter((k) => !(k in b.constraints)).sort();
}

/**
 * A pair only matters when the two sides are genuinely siblings: same field name,
 * different operations. Two occurrences inside one operation are not a sibling pair,
 * they are the same surface described twice.
 */
function siblings(fields: FieldRef[]): Array<[FieldRef, FieldRef]> {
  const pairs: Array<[FieldRef, FieldRef]> = [];
  for (let i = 0; i < fields.length; i++) {
    for (let j = i + 1; j < fields.length; j++) {
      const a = fields[i]!;
      const b = fields[j]!;
      if (a.operation !== b.operation) pairs.push([a, b]);
    }
  }
  return pairs;
}

/**
 * Run Probe A over a surface.
 *
 * For every field name that appears in more than one operation, compare the
 * constraints. Where one side states a constraint the other does not, that is a
 * FINDING and both sides are quoted with their locators. Where both sides state the
 * same constraints, that is an OK, and the shared constraint is the evidence.
 */
export function probeA(surface: Surface): Row[] {
  const rows: Row[] = [];

  for (const [name, fields] of [...surface.fieldsByName.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (fields.length < 2) continue;

    const pairs = siblings(fields);
    if (pairs.length === 0) continue;

    const reported = new Set<string>();

    for (const [a, b] of pairs) {
      const aMissing = missingOn(a, b);
      const bMissing = missingOn(b, a);

      // The interesting direction: one side carries a constraint the other lacks.
      for (const [holder, lacking] of [
        [a, b],
        [b, a],
      ] as Array<[FieldRef, FieldRef]>) {
        const onlyHere = missingOn(holder, lacking);
        if (onlyHere.length === 0) continue;

        const key = `${name}|${holder.location}|${lacking.location}|${onlyHere.join(",")}`;
        if (reported.has(key)) continue;
        reported.add(key);

        const evidence: Evidence[] = [
          {
            kind: "source",
            location: holder.location,
            quote: `${name}: ${showConstraints(holder)}`,
          },
          {
            kind: "source",
            location: lacking.location,
            quote: `${name}: ${showConstraints(lacking)}`,
          },
        ];

        rows.push({
          probe: "A",
          surface: `${lacking.operation} (${name})`,
          verdict: "FINDING",
          evidence,
          differsFrom: `${holder.operation} (${name})`,
          note:
            `"${name}" carries ${onlyHere.join(", ")} in ${holder.operation} ` +
            `and not in ${lacking.operation}.`,
        });
      }
    }

    // If every occurrence carries the same constraint set, say so, with the evidence.
    const signatures = new Set(fields.map((f) => JSON.stringify(Object.keys(f.constraints).sort())));
    if (signatures.size === 1) {
      const first = fields[0]!;
      const keys = Object.keys(first.constraints).sort();
      if (keys.length > 0) {
        rows.push({
          probe: "A",
          surface: fields.map((f) => f.operation).join(", ") + ` (${name})`,
          verdict: "OK",
          evidence: [
            {
              kind: "source",
              location: first.location,
              quote: `${name}: ${showConstraints(first)}`,
            },
          ],
          note: `every occurrence of "${name}" states ${keys.join(", ")}`,
        });
      } else {
        rows.push({
          probe: "A",
          surface: fields.map((f) => f.operation).join(", ") + ` (${name})`,
          verdict: "CANNOT_CHECK",
          evidence: [],
          note: `"${name}" appears in ${fields.length} operations and none of them states a constraint, so there is nothing to compare`,
        });
      }
    }
  }

  return rows;
}
