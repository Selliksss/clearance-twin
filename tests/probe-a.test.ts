/**
 * Probe A, against a fixture built to contain exactly the shape it looks for.
 *
 * The fixture has one field that lost its constraint (`payer`), one that kept it
 * (`amount`), one pair that disagrees about an enum (`asset`), and one field with no
 * sibling at all (`limit`). The test asserts each outcome, and asserts that the
 * contract refuses to print a verdict without evidence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { parseOpenApi } from "../src/surface.ts";
import { probeA } from "../src/probe-a.ts";
import { applyContract } from "../src/report.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(await readFile(join(here, "..", "fixtures", "sibling.json"), "utf8"));

test("the parser finds every field, with a locator", () => {
  const s = parseOpenApi(fixture, "fixture");
  const payer = s.fieldsByName.get("payer");
  assert.ok(payer, "payer should be found");
  assert.equal(payer.length, 2, "payer appears in two operations");
  for (const f of payer) {
    assert.match(f.location, /^spec:/, "every field carries a locator");
    assert.ok(f.operation.includes(" "), "every field names its operation");
  }
});

test("a constraint on one sibling and not the other is a FINDING that names the sibling", () => {
  const s = parseOpenApi(fixture, "fixture");
  const rows = applyContract(probeA(s)).rows;
  const finding = rows.find((r) => r.verdict === "FINDING" && r.surface.includes("payer"));
  assert.ok(finding, "payer should produce a finding");
  assert.equal(finding.evidence.length, 2, "both sides are quoted");
  assert.ok(finding.differsFrom, "the finding names the sibling it differs from");
  assert.match(finding.note, /pattern/, "the missing constraint is named");
});

test("the same constraint on both siblings is not a finding", () => {
  const s = parseOpenApi(fixture, "fixture");
  const rows = applyContract(probeA(s)).rows;
  const amountFindings = rows.filter((r) => r.verdict === "FINDING" && r.surface.includes("amount"));
  assert.equal(amountFindings.length, 0, "amount states the same pattern on both sides");
  const ok = rows.find((r) => r.verdict === "OK" && r.surface.includes("amount"));
  assert.ok(ok, "and it is reported as OK, with the shared constraint as evidence");
  assert.ok(ok.evidence.length > 0, "an OK carries the evidence that the guard held");
});

test("a field with no sibling is not compared", () => {
  const s = parseOpenApi(fixture, "fixture");
  const rows = applyContract(probeA(s)).rows;
  assert.equal(rows.filter((r) => r.surface.includes("limit")).length, 0, "limit has no sibling");
});

test("a field whose siblings state nothing is CANNOT CHECK, not a pass", () => {
  const doc = {
    openapi: "3.0.3",
    paths: {
      "/a": { post: { requestBody: { content: { "application/json": { schema: { type: "object", properties: { note: { type: "string" } } } } } } } },
      "/b": { post: { requestBody: { content: { "application/json": { schema: { type: "object", properties: { note: { type: "string" } } } } } } } },
    },
  };
  const s = parseOpenApi(doc, "inline");
  const rows = applyContract(probeA(s)).rows;
  const row = rows.find((r) => r.surface.includes("note"));
  assert.ok(row, "the field is reported");
  assert.equal(row.verdict, "CANNOT_CHECK", "nothing to compare is not a pass");
  assert.equal(row.evidence.length, 0, "and it carries no evidence, which is why it is not a pass");
});

test("the contract refuses to print a verdict without evidence", () => {
  const bad = [
    { probe: "A", surface: "x", verdict: "FINDING" as const, evidence: [], differsFrom: "y", note: "" },
    { probe: "A", surface: "y", verdict: "OK" as const, evidence: [], note: "" },
  ];
  const { rows, dropped } = applyContract(bad);
  assert.equal(rows.length, 0, "nothing survives");
  assert.equal(dropped.length, 2, "both are counted, not silently repaired");
});
