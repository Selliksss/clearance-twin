#!/usr/bin/env node
/**
 * The entry point.
 *
 *   probes <path-or-url>          run Probe A over an OpenAPI document
 *   probes --json <path-or-url>   emit the report as JSON
 *
 * A URL is fetched, a path is read. Nothing is written and nothing is sent: the
 * surface is public by definition, which is the point of starting with Probe A.
 */
import { readFile } from "node:fs/promises";
import { parseOpenApi } from "./surface.ts";
import type { Surface } from "./types.ts";
import { probeA } from "./probe-a.ts";
import { probeACodeFromFiles } from "./probe-a-code.ts";
import { applyContract, renderReport } from "./report.ts";
import { readdir } from "node:fs/promises";
import { join, extname } from "node:path";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const target = args.find((a) => !a.startsWith("--"));

if (!target) {
  console.error("usage: probes [--json] <path-or-url>");
  process.exit(2);
}

async function load(t: string): Promise<{ text: string; origin: string }> {
  if (/^https?:\/\//.test(t)) {
    const res = await fetch(t, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`fetch ${t} -> ${res.status}`);
    return { text: await res.text(), origin: t };
  }
  return { text: await readFile(t, "utf8"), origin: t };
}

const { text, origin } = await load(target);

// Source files: Probe A over code. Everything else: Probe A over a spec.
const SOURCE_EXT = new Set([".sol", ".rs", ".ts", ".js", ".move", ".cairo"]);

async function collectSource(root: string): Promise<Array<{ path: string; text: string }>> {
  const st = await import("node:fs/promises").then((m) => m.stat(root));
  if (st.isFile()) {
    return [{ path: root, text: await readFile(root, "utf8") }];
  }
  const out: Array<{ path: string; text: string }> = [];
  async function walk(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "target" || entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (SOURCE_EXT.has(extname(entry.name))) out.push({ path: full, text: await readFile(full, "utf8") });
    }
  }
  await walk(root);
  return out;
}

let rows;
if (SOURCE_EXT.has(extname(target))) {
  rows = probeACodeFromFiles(await collectSource(target), target);
} else {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    console.error(`could not parse ${origin} as JSON: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
  let surface: Surface;
  try {
    surface = parseOpenApi(doc, origin);
  } catch (e) {
    console.error(`${origin} is not an OpenAPI document: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
  rows = probeA(surface);
}

const report = applyContract(rows);

if (asJson) {
  console.log(JSON.stringify({ origin, ...report }, null, 2));
} else {
  console.log(renderReport(origin, report));
}

// A finding is not an error: the exit code says whether the run worked, not what it found.
process.exit(0);
