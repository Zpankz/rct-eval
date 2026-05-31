import assert from "node:assert/strict";
import { parseGateDecision, sha256Text, validatorArtifactQuality } from "../src/gate-utils.ts";

const passDecision = parseGateDecision(`Gate result:\n\n\`\`\`json\n{"verdict":"pass","passed_gates":["SPEC_CLARITY"],"failed_gates":[],"contamination_events":[],"failure_summary":"all gates passed","debugger_context":""}\n\`\`\``);
assert.equal(passDecision.verdict, "pass");
assert.deepEqual(passDecision.passed_gates, ["SPEC_CLARITY"]);

const malformedDecision = parseGateDecision("verdict: pass, trust me");
assert.equal(malformedDecision.verdict, "inconclusive");
assert.ok(malformedDecision.failed_gates.includes("STRUCTURED_GATE_PARSE"));

const incompletePassDecision = parseGateDecision('{"verdict":"pass"}');
assert.equal(incompletePassDecision.verdict, "inconclusive");
assert.ok(incompletePassDecision.failed_gates.includes("STRUCTURED_GATE_PARSE"));

const contaminatedDecision = parseGateDecision(JSON.stringify({
  verdict: "contaminated",
  passed_gates: [],
  failed_gates: ["CONTAMINATION"],
  contamination_events: ["validator saw developer output"],
  failure_summary: "forbidden context crossing",
  debugger_context: "",
}));
assert.equal(contaminatedDecision.verdict, "contaminated");
assert.deepEqual(contaminatedDecision.contamination_events, ["validator saw developer output"]);

const objectDebuggerContextDecision = parseGateDecision(JSON.stringify({
  verdict: "fail",
  passed_gates: ["SPEC_CLARITY"],
  failed_gates: ["HIDDEN_VALIDATION"],
  contamination_events: [],
  failure_summary: "artifact evidence missing",
  debugger_context: {
    repo_facts: ["no code modifications"],
    logs: ["workflow smoke skipped"],
  },
}));
assert.equal(objectDebuggerContextDecision.verdict, "fail");
assert.equal(objectDebuggerContextDecision.failed_gates.includes("STRUCTURED_GATE_PARSE"), false);
assert.match(objectDebuggerContextDecision.debugger_context, /no code modifications/);
assert.match(objectDebuggerContextDecision.debugger_context, /workflow smoke skipped/);

assert.equal(
  sha256Text("abc"),
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
);

const summaryOnlyValidator = `Rationale:\n- Matrix covers happy paths.\n- Embedded executable Python test file plus shell commands directly in artifact.\nKey executable commands are embedded in:\n- \`rct-eval/round-1/validator-plan.md\``;
const summaryQuality = validatorArtifactQuality(summaryOnlyValidator);
assert.equal(summaryQuality.ok, false);
assert.ok(summaryQuality.missing.includes("concrete test matrix"));
assert.ok(summaryQuality.missing.includes("executable commands or test file"));
assert.ok(summaryQuality.missing.includes("no self-reference-only command claim"));

const publicOnlyValidator = `## Test matrix\n| id | purpose | input | expected output | exact command/test file |\n| T01 | public positive addition | \`1 2\` / \`1 + 2\` | \`3\` | \`python /tmp/test_add.py --case T01\` |\n| T02 | public mixed-sign addition | \`-1 1\` / \`-1 + 1\` | \`0\` | \`python /tmp/test_add.py --case T02\` |\n\n## Executable commands\n\`\`\`bash\npython /tmp/test_add.py --case T01\npython /tmp/test_add.py --case T02\n\`\`\`\n`;
const publicOnlyQuality = validatorArtifactQuality(publicOnlyValidator);
assert.equal(publicOnlyQuality.ok, false);
assert.ok(publicOnlyQuality.missing.includes("non-public hidden/edge/stress row"));
assert.ok(publicOnlyQuality.missing.includes("non-public hidden/edge/stress executable coverage"));

const concreteValidator = `## Test matrix\n| id | purpose | input | expected output | exact command/test file |\n| T01 | public positive addition | \`1 2\` / \`1 + 2\` | \`3\` | \`python /tmp/test_add.py --case T01\` |\n| T02 | public mixed-sign addition | \`-1 1\` / \`-1 + 1\` | \`0\` | \`python /tmp/test_add.py --case T02\` |\n| T03 | non-public edge zero addition | \`0 0\` / \`0 + 0\` | \`0\` | \`python /tmp/test_add.py --case T03\` |\n| T04 | non-public stress large addition | \`2147483647 1\` / \`2147483647 + 1\` | \`2147483648\` | \`python /tmp/test_add.py --case T04\` |\n\n## Executable commands\n\`\`\`bash\npython /tmp/test_add.py --case T01\npython /tmp/test_add.py --case T02\npython /tmp/test_add.py --case T03\npython /tmp/test_add.py --case T04\n\`\`\`\n`;
const concreteQuality = validatorArtifactQuality(concreteValidator);
assert.equal(concreteQuality.ok, true);
assert.deepEqual(concreteQuality.missing, []);

console.log("rct-eval helper tests passed");
