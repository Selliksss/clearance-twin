/**
 * The report contract.
 *
 * The rules in SPEC.md §5 are enforced here rather than trusted: a finding that
 * cannot name its sibling, or a verdict that arrives without evidence, is dropped
 * and counted, so the harness holds itself to the standard it measures platforms
 * against.
 */
import type { Evidence, Row } from "./types.ts";

/** Render one piece of evidence as a single quotable line. */
export function renderEvidence(e: Evidence): string {
  switch (e.kind) {
    case "source":
      return `${e.location}  (${e.quote})`;
    case "tx":
      return `tx:${e.hash}${e.note ? `  (${e.note})` : ""}`;
    case "api":
      return `api:${e.request} -> ${e.response}${e.field ? `  (${e.field})` : ""}`;
  }
}

export interface CheckedReport {
  rows: Row[];
  /** Rows the contract refused to print, with the reason. */
  dropped: Array<{ row: Row; reason: string }>;
}

/**
 * Apply the contract. A row that breaks a rule is dropped rather than repaired,
 * because a repaired row would be exactly the kind of unearned claim this looks for.
 */
export function applyContract(rows: Row[]): CheckedReport {
  const kept: Row[] = [];
  const dropped: Array<{ row: Row; reason: string }> = [];

  for (const row of rows) {
    if (row.verdict === "CANNOT_CHECK") {
      kept.push(row);
      continue;
    }
    if (row.evidence.length === 0) {
      dropped.push({ row, reason: "a verdict without evidence" });
      continue;
    }
    if (row.verdict === "FINDING" && !row.differsFrom) {
      dropped.push({ row, reason: "a finding that does not name its sibling" });
      continue;
    }
    kept.push(row);
  }

  return { rows: kept, dropped };
}

/** Print the report in the shape SPEC.md §5 shows. */
export function renderReport(origin: string, report: CheckedReport): string {
  const lines: string[] = [];
  lines.push(`target: ${origin}`);
  lines.push("");

  const width = { probe: 5, surface: 30, verdict: 13 };
  for (const r of report.rows) {
    width.surface = Math.max(width.surface, Math.min(60, r.surface.length));
  }

  lines.push(
    `${"probe".padEnd(width.probe)}  ${"surface".padEnd(width.surface)}  ${"verdict".padEnd(width.verdict)}  evidence`
  );
  lines.push(
    `${"-".repeat(width.probe)}  ${"-".repeat(width.surface)}  ${"-".repeat(width.verdict)}  ${"-".repeat(40)}`
  );

  for (const r of report.rows) {
    const first = r.evidence[0] ? renderEvidence(r.evidence[0]) : "";
    lines.push(
      `${r.probe.padEnd(width.probe)}  ${r.surface.slice(0, width.surface).padEnd(width.surface)}  ${r.verdict.padEnd(width.verdict)}  ${first}`
    );
    for (const e of r.evidence.slice(1)) {
      lines.push(`${" ".repeat(width.probe + width.surface + width.verdict + 6)}${renderEvidence(e)}`);
    }
    if (r.differsFrom) {
      lines.push(`${" ".repeat(width.probe + width.surface + width.verdict + 6)}differs from: ${r.differsFrom}`);
    }
    lines.push(`${" ".repeat(width.probe + width.surface + width.verdict + 6)}${r.note}`);
  }

  const findings = report.rows.filter((r) => r.verdict === "FINDING").length;
  const ok = report.rows.filter((r) => r.verdict === "OK").length;
  const cannot = report.rows.filter((r) => r.verdict === "CANNOT_CHECK").length;

  lines.push("");
  lines.push(`${findings} finding(s), ${ok} ok, ${cannot} cannot check, ${report.dropped.length} dropped by the contract`);
  if (report.dropped.length > 0) {
    for (const d of report.dropped) {
      lines.push(`  dropped: ${d.row.surface} - ${d.reason}`);
    }
  }

  return lines.join("\n");
}
