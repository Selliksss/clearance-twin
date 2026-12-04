#!/usr/bin/env node
/**
 * The entry point.
 *
 *   probes <target>            run every applicable probe and print the report
 *   probes --json <target>     the same, as JSON
 *   probes --list              the probes, and what each one asks
 *
 * A target is an OpenAPI document (path or URL) or a source tree. The runner
 * decides what applies and says plainly what does not; nothing is written and
 * nothing is sent.
 */
import { runTarget } from "./run.ts";
import { PROBES } from "./registry.ts";
import { applyContract, renderReport } from "./report.ts";

const args = process.argv.slice(2);

if (args.includes("--list") || args.includes("-l")) {
  for (const p of PROBES) {
    console.log(`${p.id}  ${p.question}`);
  }
  process.exit(0);
}

const asJson = args.includes("--json");
const target = args.find((a) => !a.startsWith("-"));

if (!target) {
  console.error("usage: probes [--json] [--list] <path-or-url>");
  process.exit(2);
}

let result;
try {
  result = await runTarget(target);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

const report = applyContract(result.rows);

if (asJson) {
  console.log(
    JSON.stringify(
      {
        target: result.origin,
        kind: result.kind,
        skippedProbes: result.skipped,
        ...report,
      },
      null,
      2,
    ),
  );
} else {
  console.log(renderReport(result.origin, report));
  if (result.skipped.length > 0) {
    console.log("");
    console.log("not applicable here:");
    for (const s of result.skipped) {
      console.log(`  ${s.id}  ${s.question}`);
    }
  }
}

// A finding is not an error: the exit code says whether the run worked, not what it found.
process.exit(0);
