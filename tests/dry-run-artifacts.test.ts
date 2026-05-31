import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseGateDecision, validatorArtifactQuality } from "../src/gate-utils.ts";

const root = process.env.RCT_EVAL_DRY_RUN_ROOT;
assert.ok(root, "Set RCT_EVAL_DRY_RUN_ROOT to the checkout/workflow cwd containing dry-run artifacts.");

const required = [
  "rct-eval/intake-contract.md",
  "rct-eval/round-1/developer-handoff.md",
  "rct-eval/round-1/validator-plan.md",
  "rct-eval/round-1/orchestrator-gate.md",
  "rct-eval/artifact-manifest.json",
];

for (const rel of required) {
  const path = join(root, rel);
  assert.ok(existsSync(path), `${rel} missing`);
  assert.ok(statSync(path).size > 0, `${rel} empty`);
}

const manifestPath = join(root, "rct-eval/artifact-manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
  schema_version: number;
  artifacts: Array<{
    kind: string;
    author: string;
    recipients: string[];
    depends_on?: string[];
    path?: string;
    sha256?: string;
  }>;
};
assert.equal(manifest.schema_version, 1);
assert.ok(Array.isArray(manifest.artifacts));

const byKind = new Map(manifest.artifacts.map((artifact) => [artifact.kind, artifact]));
for (const kind of ["intake-contract", "developer-handoff", "validator-plan", "orchestrator-verdict"]) {
  assert.ok(byKind.has(kind), `manifest missing ${kind}`);
}

const dev = byKind.get("developer-handoff")!;
const val = byKind.get("validator-plan")!;
const gate = byKind.get("orchestrator-verdict")!;
assert.equal(dev.author, "developer");
assert.equal(val.author, "validator");
assert.equal(gate.author, "orchestrator");
assert.deepEqual(dev.recipients, ["orchestrator"]);
assert.deepEqual(val.recipients, ["orchestrator"]);
assert.ok(gate.recipients.includes("debugger"));
assert.ok(!JSON.stringify(val.depends_on ?? []).includes("developer-handoff"), "validator depends on developer output");

const roleArtifactPath = (artifact: { path?: string }) => {
  assert.ok(artifact.path, "role artifact missing path");
  return join(root, artifact.path);
};

function changedCreatedSection(text: string): string {
  const match = text.match(/(?:^|\n)#{0,6}\s*(?:Changed(?: artifact files)?|Changed\/created|Changed files|Created files)\s*:?\s*\n(?<body>(?:\s*-.*(?:\n|$))+)/i);
  return match?.groups?.body ?? "";
}

function assertNoChangedCreatedBoundaryLeak(role: string, text: string, forbidden: string[]) {
  const section = changedCreatedSection(text);
  for (const rel of forbidden) {
    assert.ok(!section.includes(rel), `${role} changed/created section lists cross-role artifact: ${rel}`);
  }
}

const developerText = readFileSync(roleArtifactPath(dev), "utf8");
const validatorText = readFileSync(roleArtifactPath(val), "utf8");

assert.match(
  developerText,
  /`git status --short`[\s\S]{0,160}(?:\?\? rct-eval\/|exit(?: code)?\s*[:=→-]?\s*0|✅)/i,
  "developer handoff must capture git status --short proof",
);
assert.match(
  developerText,
  /`git diff --exit-code`[\s\S]{0,160}(?:exit(?: code)?\s*[:=→-]?\s*0|no (?:tracked )?(?:file )?diffs?|✅)/i,
  "developer handoff must capture exact git diff --exit-code proof",
);
assert.doesNotMatch(
  developerText,
  /`git diff --name-only`|scoped code diff check|`git diff --stat/i,
  "developer handoff must not substitute other diff commands for git diff --exit-code",
);

const validatorQuality = validatorArtifactQuality(validatorText);
assert.equal(validatorQuality.ok, true, `validator artifact quality missing: ${validatorQuality.missing.join(", ")}`);
assert.match(
  validatorText,
  /\bT0[3-9]\b[\s\S]{0,240}\b(?:hidden|edge|stress|adversarial|regression|misuse|boundary|zero|large|overflow)\b/i,
  "validator artifact must include non-public hidden/edge/stress coverage beyond T01/T02",
);

assertNoChangedCreatedBoundaryLeak("developer", developerText, [
  "rct-eval/round-1/validator-plan.md",
  "rct-eval/round-1/orchestrator-gate.md",
  "rct-eval/artifact-manifest.json",
]);
assertNoChangedCreatedBoundaryLeak("validator", validatorText, [
  "rct-eval/round-1/developer-handoff.md",
  "rct-eval/round-1/orchestrator-gate.md",
  "rct-eval/artifact-manifest.json",
]);

for (const artifact of manifest.artifacts) {
  if (!artifact.path || !artifact.sha256) continue;
  const artifactPath = join(root, artifact.path);
  const digest = createHash("sha256").update(readFileSync(artifactPath)).digest("hex");
  assert.equal(digest, artifact.sha256, `hash mismatch: ${artifact.path}`);
}

const decision = parseGateDecision(readFileSync(join(root, "rct-eval/round-1/orchestrator-gate.md"), "utf8"));
assert.ok(["pass", "fail", "inconclusive", "contaminated"].includes(decision.verdict));
if (validatorQuality.ok) {
  assert.ok(
    !decision.failed_gates.includes("HIDDEN_VALIDATION"),
    "static validator quality ok must not coexist with hidden validation failure",
  );
}

const validatorForbiddenChangedArtifacts = [
  "rct-eval/round-1/developer-handoff.md",
  "rct-eval/round-1/orchestrator-gate.md",
  "rct-eval/artifact-manifest.json",
];
const validatorChanged = changedCreatedSection(validatorText);
const validatorOnlySelfReportsOwnArtifact =
  validatorChanged.includes("rct-eval/round-1/validator-plan.md") &&
  validatorForbiddenChangedArtifacts.every((rel) => !validatorChanged.includes(rel)) &&
  !JSON.stringify(val.depends_on ?? []).includes("developer-handoff");
if (validatorOnlySelfReportsOwnArtifact) {
  assert.doesNotMatch(
    decision.failure_summary,
    /validator-plan\.md.*report-format violation|workflow-generated validator-plan\.md/i,
    "validator-owned artifact self-report must not be treated as TEST_QUALITY/PROGRESS report-format failure",
  );
}

if (decision.verdict === "pass") {
  assert.ok(decision.passed_gates.length > 0, "pass has no passed gates");
  assert.equal(decision.failed_gates.length, 0, "pass has failed gates");
  assert.equal(decision.contamination_events.length, 0, "pass has contamination");
}

console.log("dry-run artifact evidence verified");
