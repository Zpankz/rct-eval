# Role-owned artifact self-report debugger report

## Scope

Inspected completed dry-run `d1941660` artifacts in `/Users/mikhail/rct-eval`. No source/test files changed. This report records root cause and the minimal recommended TDD prompt/test fix.

## Root cause

The Orchestrator gate prompt overgeneralizes workflow artifact self-reports. It says any role prose that lists `workflow-generated artifacts` under changed/created is a report-format violation. That blocks legitimate role-owned self-reporting.

Evidence:

- `round-1/validator-plan.md:3-4` lists only the Validator-owned artifact under a Validator-owned heading:
  - `Changed/created Validator artifacts:`
  - `rct-eval/round-1/validator-plan.md`
- `artifact-manifest.json` records that same path as `author: "validator"`, `kind: "validator-plan"`, with `depends_on: ["rct-eval/intake-contract.md"]` only.
- `tests/dry-run-artifacts.test.ts:79-83` already encodes the intended boundary: Validator changed/created prose must not list Developer handoff, Orchestrator gate, or artifact-manifest, but it does not forbid `rct-eval/round-1/validator-plan.md`.
- `rct-eval.ts:171` gate prompt lacks that exception and says to treat `workflow-generated artifacts` in changed/created prose as a TEST_QUALITY/PROGRESS violation.
- `round-1/orchestrator-gate.md:15-17` shows the false failure: no contamination, but failed `TEST_QUALITY` and `PROGRESS` solely because Validator listed its own `validator-plan.md`.

So defect is gate policy wording + missing regression assertion. Cross-role artifact listings should remain blocked; role-owned output path listings should be allowed.

## Exact minimal changes

### 1. Add RED dry-run regression test

Modify `tests/dry-run-artifacts.test.ts` after the existing `decision` parse around line 92.

Recommended addition:

```ts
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
```

This fails against current `d1941660` artifacts because the gate summary says `workflow-generated validator-plan.md` is a report-format violation. It preserves existing cross-role blocking because `assertNoChangedCreatedBoundaryLeak("validator", ...)` still forbids Developer, Orchestrator, and manifest paths.

### 2. Tighten only the Orchestrator gate prompt

In `rct-eval.ts:171`, replace this sentence:

```text
Treat role prose that lists workflow-generated artifacts under changed/created as a report-format violation unless corroborated by actual dependency/tool-event evidence. Record that as TEST_QUALITY/PROGRESS issue, not VALIDATOR_INDEPENDENCE contamination.
```

with:

```text
Treat role prose that lists other-role or global workflow-generated artifacts under changed/created as a report-format violation unless corroborated by actual dependency/tool-event evidence. Other-role/global artifacts include Developer artifacts in Validator prose, Validator artifacts in Developer prose, Orchestrator gate artifacts, and artifact-manifest.json. A role may list its own workflow output path under its own changed/created section (for example, Developer handoff in Developer prose or Validator plan in Validator prose); that role-owned self-report is not a TEST_QUALITY/PROGRESS failure by itself. Record only forbidden cross-role/global listings as TEST_QUALITY/PROGRESS issues, not VALIDATOR_INDEPENDENCE contamination.
```

Optional extra clarity in `rct-eval.ts:152` Validator prompt, not strictly required:

```text
The current Validator output path is Validator-owned and may be listed if you use a changed/created section.
```

## Validation commands

```bash
cd /Users/mikhail/rct-eval

# Install deps if this checkout has no node_modules/tsx.
npm ci

# RED before prompt/artifact regeneration: current d1941660 gate should fail new regression.
RCT_EVAL_DRY_RUN_ROOT=/Users/mikhail npm run test:dry-run --silent

# GREEN after prompt change and regenerating dry-run artifacts.
RCT_EVAL_DRY_RUN_ROOT=<new-dry-run-parent> npm run test:dry-run --silent

# Full validation.
npm run validate
```

Local note: this environment currently lacks `node_modules/.bin/tsx`; `npx --no-install tsx ...` exits before tests run. Run `npm ci` first for executable validation.

## Prevention

Keep three categories separate in prompts and tests:

1. role-owned workflow output path: allowed self-report;
2. other-role/global workflow artifacts: blocked in changed/created prose;
3. actual contamination evidence: only manifest dependency, allowed-input, hash, or tool-event evidence.
