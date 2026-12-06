#!/usr/bin/env node
/**
 * The entry point.
 *
 *   probes <target>            run every applicable probe and print the report
 *   probes --json <target>     the same, as JSON
 *   probes --live <target>     answer the questions the static read could not
 *   probes --list              the probes, and what each one asks
 *
 * A target is an OpenAPI document (path or URL) or a source tree. The runner
 * decides what applies and says plainly what does not; nothing is written and
 * nothing is sent.
 *
 * `--live` is the only mode that runs anything. It deploys the target to a chain on
 * this machine, calls it as an account it has never seen, and reports the transaction
 * hash. It never touches a network and never sends anything anywhere.
 */
import { statSync } from "node:fs";
import { runTarget } from "./run.ts";
import { PROBES } from "./registry.ts";
import { applyContract, renderReport } from "./report.ts";
import { ask } from "./live.ts";

const args = process.argv.slice(2);

if (args.includes("--list") || args.includes("-l")) {
  for (const p of PROBES) {
    console.log(`${p.id}  ${p.question}`);
  }
  process.exit(0);
}

const asJson = args.includes("--json");
const wantsLive = args.includes("--live");
const target = args.find((a) => !a.startsWith("-"));

if (!target) {
  console.error("usage: probes [--json] [--live] [--list] <path-or-url>");
  process.exit(2);
}

let result;
try {
  result = await runTarget(target);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

// The live half, when asked for. Each row that carries a question is replaced by the
// answer, and the static observation is kept inside the note rather than thrown away:
// the reader should see both what was read and what was run.
if (wantsLive) {
  let root: string | null = null;
  try {
    root = statSync(target).isDirectory() ? target : null;
  } catch {
    root = null;
  }
  if (root) {
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows[i]!;
      if (!row.live) continue;
      const answer = await ask(row.live, root);
      const { live: _asked, ...rest } = row;
      result.rows[i] = {
        ...rest,
        verdict: answer.verdict,
        evidence: [...answer.evidence, ...row.evidence],
        differsFrom:
          answer.verdict === "FINDING" && row.live.observe
            ? `${row.live.observe.signature} is asked as a fact about the account, and answers with what the account declared`
            : answer.verdict === "FINDING"
              ? `${row.live.call.signature} moves value to an address the caller names`
              : row.differsFrom,
        note: `${answer.note}. Static read: ${row.note}`,
      };
    }
  }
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
