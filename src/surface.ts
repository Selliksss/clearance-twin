/**
 * Read a machine-readable surface and flatten it into fields we can compare.
 *
 * OpenAPI first, because Probe A is pure comparison and needs no model and no chain.
 * The parser keeps the location of every field, because a finding without a locator
 * is not evidence. See SPEC.md §4, Probe A.
 */
import { CONSTRAINT_KEYS, type FieldRef, type Surface } from "./types.ts";

type Json = Record<string, unknown>;

/** Walk a schema, collecting the fields a caller supplies, with their constraints. */
function collectFields(
  schema: unknown,
  operation: string,
  location: string,
  out: FieldRef[],
  depth = 0
): void {
  if (depth > 12 || !schema || typeof schema !== "object") return;
  const s = schema as Json;

  // A $ref is not followed: the locator would point at the wrong operation, and a
  // finding that cannot name where the field is written is not a finding.
  if (typeof s.$ref === "string") return;

  const props = s.properties;
  if (props && typeof props === "object") {
    const required = new Set(Array.isArray(s.required) ? (s.required as string[]) : []);
    for (const [name, raw] of Object.entries(props as Json)) {
      const p = (raw ?? {}) as Json;
      const constraints: Record<string, unknown> = {};
      for (const key of CONSTRAINT_KEYS) {
        if (p[key] !== undefined) constraints[key] = p[key];
      }
      out.push({
        name,
        operation,
        location: `${location}.properties.${name}`,
        type: typeof p.type === "string" ? p.type : undefined,
        constraints,
        required: required.has(name),
        description: typeof p.description === "string" ? p.description : undefined,
      });
      // Nested objects and array items carry fields too.
      collectFields(p.items, operation, `${location}.properties.${name}.items`, out, depth + 1);
      if (p.type === "object" || p.properties) {
        collectFields(p, operation, `${location}.properties.${name}`, out, depth + 1);
      }
    }
  }

  // allOf/anyOf/oneOf: walk each branch with the same locator suffix.
  for (const comb of ["allOf", "anyOf", "oneOf"] as const) {
    const branches = s[comb];
    if (Array.isArray(branches)) {
      branches.forEach((b, i) => collectFields(b, operation, `${location}.${comb}[${i}]`, out, depth + 1));
    }
  }
}

/** Parse an OpenAPI document into a Surface. */
export function parseOpenApi(doc: unknown, origin: string): Surface {
  if (!doc || typeof doc !== "object") throw new Error("not an object");
  const d = doc as Json;
  const paths = d.paths;
  if (!paths || typeof paths !== "object") throw new Error("no paths: not an OpenAPI document");

  const all: FieldRef[] = [];
  const methods = ["get", "post", "put", "patch", "delete", "head", "options"] as const;

  for (const [path, item] of Object.entries(paths as Json)) {
    if (!item || typeof item !== "object") continue;
    for (const method of methods) {
      const op = (item as Json)[method];
      if (!op || typeof op !== "object") continue;
      const o = op as Json;
      const label = `${method.toUpperCase()} ${path}`;
      const base = `spec:paths.${path}.${method}`;

      // parameters (path, query, header)
      const params = o.parameters;
      if (Array.isArray(params)) {
        params.forEach((raw, i) => {
          const p = (raw ?? {}) as Json;
          const name = typeof p.name === "string" ? p.name : null;
          if (!name) return;
          const schema = (p.schema ?? {}) as Json;
          const constraints: Record<string, unknown> = {};
          for (const key of CONSTRAINT_KEYS) {
            if (schema[key] !== undefined) constraints[key] = schema[key];
          }
          all.push({
            name,
            operation: label,
            location: `${base}.parameters[${i}]`,
            type: typeof schema.type === "string" ? schema.type : undefined,
            constraints,
            required: p.required === true,
            description: typeof p.description === "string" ? p.description : undefined,
          });
        });
      }

      // request body
      const rb = o.requestBody as Json | undefined;
      if (rb && typeof rb === "object") {
        const content = rb.content as Json | undefined;
        if (content && typeof content === "object") {
          for (const [mime, media] of Object.entries(content as Json)) {
            const schema = ((media ?? {}) as Json).schema;
            collectFields(schema, label, `${base}.requestBody.content.${mime}.schema`, all);
          }
        }
      }

      // response bodies, so a comparison can also be made across what comes back
      const responses = o.responses as Json | undefined;
      if (responses && typeof responses === "object") {
        for (const [code, resp] of Object.entries(responses as Json)) {
          const content = ((resp ?? {}) as Json).content as Json | undefined;
          if (!content || typeof content !== "object") continue;
          for (const [mime, media] of Object.entries(content as Json)) {
            const schema = ((media ?? {}) as Json).schema;
            collectFields(schema, label, `${base}.responses.${code}.content.${mime}.schema`, all);
          }
        }
      }
    }
  }

  const fieldsByName = new Map<string, FieldRef[]>();
  for (const f of all) {
    const list = fieldsByName.get(f.name);
    if (list) list.push(f);
    else fieldsByName.set(f.name, [f]);
  }

  return { origin, kind: "openapi", fieldsByName };
}
