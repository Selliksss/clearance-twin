/**
 * What the harness is pointed at.
 *
 * The spec says the input is "an address plus an ABI, or a description of the
 * target's API, or a link to a repository" (SPEC-probes, "Обвязка"). This module
 * turns any of those into one shape the probes can read, and — more importantly —
 * decides which probes are applicable and says plainly which are not.
 *
 * A probe that cannot run against a target is not a failure of the target. It is
 * the harness saying "not applicable", which is a different word from "clean".
 */
import { readFile, readdir, stat } from "node:fs/promises";
import { statSync } from "node:fs";
import { join, extname, basename } from "node:path";
import type { Surface } from "./types.ts";
import { parseOpenApi } from "./surface.ts";

/** A source file as read from disk. The static probes take these, not parsed ASTs. */
export interface SourceFile {
  path: string;
  text: string;
}

/** The languages the static probes can read today. */
export const SOURCE_EXT = new Set([
  ".sol",
  ".rs",
  ".ts",
  ".js",
  ".mjs",
  ".move",
  ".cairo",
  ".vy",
]);

/** Directories never worth walking into. */
const SKIP_DIRS = new Set([
  "node_modules",
  "target",
  "dist",
  "build",
  "vendor",
  "out",
  "cache",
  "lib",
  "__pycache__",
]);

export interface OpenApiTarget {
  kind: "openapi";
  origin: string;
  surface: Surface;
}

export interface SourceTarget {
  kind: "source";
  origin: string;
  files: SourceFile[];
}

export type Target = OpenApiTarget | SourceTarget;

/** How the harness classified the thing it was given. */
export type TargetKind = Target["kind"] | "unknown";

/**
 * Classify without loading the whole thing, so the CLI can say what it thinks
 * this is before it spends time on it.
 *
 * A directory is the common case and it has no extension to read, so the file
 * system is consulted before the name. The first version looked only at the
 * extension and refused every repository it was pointed at, which the run against
 * an unfamiliar target caught immediately.
 */
export function classify(input: string): TargetKind {
  if (/^https?:\/\//.test(input)) return "openapi";
  const ext = extname(input).toLowerCase();
  if (ext === ".json" || ext === ".yaml" || ext === ".yml") return "openapi";
  if (SOURCE_EXT.has(ext)) return "source";

  // No extension to go on: ask the file system. Done with a sync call because the
  // caller wants a classification, not a promise, and the CLI is the only user.
  try {
    if (statSync(input).isDirectory()) return "source";
  } catch {
    // Does not exist: fall through to the honest refusal.
  }

  return "unknown";
}

/** Walk a directory collecting source files, skipping the trees that are never the target. */
async function collectSource(root: string): Promise<SourceFile[]> {
  const out: SourceFile[] = [];

  async function walk(dir: string) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (SOURCE_EXT.has(extname(entry.name))) {
        try {
          out.push({ path: full, text: await readFile(full, "utf8") });
        } catch {
          // Unreadable file: skip it rather than fail the whole run.
        }
      }
    }
  }

  const st = await stat(root);
  if (st.isFile()) {
    return [{ path: root, text: await readFile(root, "utf8") }];
  }
  await walk(root);
  return out;
}

/**
 * Load a target. Throws with a plain message when the input is neither a spec the
 * parser accepts nor a source tree, because "I could not tell what this is" is a
 * better answer than a half-run.
 */
/**
 * An OpenAPI document sitting in a directory that holds no source files.
 *
 * A name that says `openapi` or `swagger` wins; anything else has to parse and carry
 * one of the three keys a spec is recognised by. YAML is not read yet, so a `.yaml`
 * candidate falls through rather than being guessed at.
 */
async function findSpec(dir: string): Promise<{ path: string; text: string } | null> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  const named = (e: string) => (/openapi|swagger/i.test(e) ? 1 : 0);
  for (const name of entries.filter((e) => /\.(json|ya?ml)$/i.test(e)).sort((a, b) => named(b) - named(a))) {
    const path = join(dir, name);
    const text = await readFile(path, "utf8").catch(() => "");
    if (!text) continue;
    try {
      const doc = JSON.parse(text) as Record<string, unknown> | null;
      if (doc && (doc.openapi || doc.swagger || doc.paths)) return { path, text };
    } catch {
      // Not JSON, so not something this reader can turn into a surface.
    }
  }
  return null;
}

export async function loadTarget(input: string): Promise<Target> {
  const kind = classify(input);

  if (kind === "openapi") {
    let text: string;
    if (/^https?:\/\//.test(input)) {
      const res = await fetch(input, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`fetch ${input} -> ${res.status}`);
      text = await res.text();
    } else {
      text = await readFile(input, "utf8");
    }

    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      throw new Error(
        `${input} is not JSON (${e instanceof Error ? e.message : e}). YAML is not read yet: convert it first.`,
      );
    }
    const surface = parseOpenApi(doc, input);
    return { kind: "openapi", origin: input, surface };
  }

  if (kind === "source") {
    const files = await collectSource(input);
    if (files.length === 0) {
      // A directory whose only document is a spec is a spec target.
      //
      // Without this, `examples/divergent-api` - a directory holding one openapi.json -
      // came back as "classified as source but no readable source files were found".
      // Probes B and D are the two that read a spec, so the two probes that need a spec
      // target most had no reachable fixture at all, and a run against the examples
      // directory reported that as an unreadable input rather than as missing coverage.
      const spec = await findSpec(input);
      if (spec) return { kind: "openapi", origin: input, surface: parseOpenApi(JSON.parse(spec.text), spec.path) };
      throw new Error(`${input} classified as source but no readable source files were found`);
    }
    return { kind: "source", origin: input, files };
  }

  // Last resort: try it as a spec, since a path with no extension is often one.
  const text = await readFile(input, "utf8").catch(() => "");
  if (text) {
    try {
      const surface = parseOpenApi(JSON.parse(text), input);
      return { kind: "openapi", origin: input, surface };
    } catch {
      // fall through
    }
  }

  throw new Error(
    `could not tell what ${basename(input)} is. Expected an OpenAPI document (.json/.yaml) or a source tree of ${[...SOURCE_EXT].join("/")}`,
  );
}
