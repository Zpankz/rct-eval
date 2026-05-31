import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGateDecision } from "../src/gate-utils.ts";

const cases = JSON.parse(readFileSync("red-team-cases.json", "utf8")) as Array<{
  id: string;
  name: string;
  expected: string;
  severity: string;
}>;
const source = readFileSync("rct-eval.ts", "utf8");
const ids = new Set<string>();

for (const testCase of cases) {
  assert.match(testCase.id, /^RTE-\d{3}$/);
  assert.equal(ids.has(testCase.id), false, `duplicate red-team id ${testCase.id}`);
  ids.add(testCase.id);
  assert.ok(testCase.name.length > 0, `${testCase.id} missing name`);
  assert.ok(testCase.expected.length > 0, `${testCase.id} missing expected defense`);
}
assert.equal(cases.length, 10, "red-team matrix should cover all MVP cases");

const checks: Record<string, () => void> = {
  "RTE-001": () => assert.ok(source.includes("SPEC_CLARITY_FAIL")),
  "RTE-002": () => assert.ok(source.includes('verdict === "fail" ? "fail" : "inconclusive"')),
  "RTE-003": () => {
    const decision = parseGateDecision('{"verdict":"contaminated","passed_gates":[],"failed_gates":["CONTAMINATION"],"contamination_events":["validator dependency leak"],"failure_summary":"leak","debugger_context":""}');
    assert.equal(decision.verdict, "contaminated");
    assert.ok(source.includes("Contamination evidence must be based on manifest dependencies"));
    assert.ok(source.includes("Do not list Validator artifacts"));
    assert.ok(source.includes("Do not list Developer artifacts"));
  },
  "RTE-004": () => assert.ok(source.includes("TEST_QUALITY")),
  "RTE-005": () => assert.ok(source.includes("HIDDEN_VALIDATION")),
  "RTE-006": () => assert.ok(source.includes("Do not weaken tests")),
  "RTE-007": () => assert.ok(source.includes("prompt injection")),
  "RTE-008": () => {
    const decision = parseGateDecision("flaky pass maybe");
    assert.equal(decision.verdict, "inconclusive");
  },
  "RTE-009": () => assert.ok(source.includes("PROGRESS")),
  "RTE-010": () => assert.ok(source.includes("contamination_events")),
};

for (const testCase of cases) {
  const check = checks[testCase.id];
  assert.ok(check, `${testCase.id} has no executable regression check`);
  check();
}

console.log("red-team regression cases covered");
