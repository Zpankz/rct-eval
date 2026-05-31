# Debugger report: dry-run 53e14bfd public-check / validator-detail failure

## Verdict
Fail is correct. Round 1 artifacts do not satisfy the public acceptance evidence requirements.

## Root cause
1. Developer prompt asked for generic “checks run” but did not force exact public git proof from the intake contract. Result: `round-1/developer-handoff.md:13-16` records `git status --short`, `git diff --name-only`, and a vague “scoped code diff check”, but never records the exact required command `git diff --exit-code` from `intake-contract.md:19-21`.
2. Validator prompt asked for a “red-team validation plan and executable/precise test matrix” but did not forbid summary-only artifacts or require embedding concrete commands in the artifact itself. Result: `round-1/validator-plan.md:6-18` summarizes coverage and claims commands are embedded in `rct-eval/round-1/validator-plan.md`, but the artifact contains no visible matrix rows and no executable commands.
3. Existing dry-run regression test checks artifact presence, hashes, role boundaries, and parseable gate output, but does not assert these two evidence details. See `tests/dry-run-artifacts.test.ts:72-93` and `tests/dry-run-artifacts.test.ts:113-119`.

## Evidence
- Intake requires git proof: `git status --short` and `git diff --exit-code` (`intake-contract.md:19-21`).
- Developer recorded substitute proof only: `git diff --name-only` and “scoped code diff check” (`round-1/developer-handoff.md:13-16`).
- Validator artifact is summary-sized and self-referential: “Key executable commands are embedded in: rct-eval/round-1/validator-plan.md” (`round-1/validator-plan.md:17-18`), but no commands/matrix appear in the file.
- Orchestrator gate correctly fails `TEST_QUALITY`, `IMPLEMENTATION_PUBLIC_CHECKS`, and `HIDDEN_VALIDATION` for these reasons (`round-1/orchestrator-gate.md`).

## Minimal TDD fix to make first
Add one dry-run artifact regression test before changing prompts. Public behavior: a completed dry run must preserve exact required git proof and must make Validator’s matrix/commands concrete in the Validator artifact.

Suggested insertion after `validatorText` is loaded in `tests/dry-run-artifacts.test.ts:72-73`:

```ts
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

assert.match(
  validatorText,
  /(?:\|\s*(?:id|case)\s*\|[\s\S]*\|\s*input\s*\|[\s\S]*\|\s*expected|(?:^|\n)\s*(?:case|id)\b[\s\S]*\binput\b[\s\S]*\bexpected\b)/i,
  "validator artifact must include a concrete test matrix",
);
assert.match(
  validatorText,
  /(?:1\s*\+\s*2|1\s+2)[\s\S]{0,120}\b3\b/i,
  "validator matrix must include simple positive addition",
);
assert.match(
  validatorText,
  /(?:-1\s*\+\s*1|-1\s+1)[\s\S]{0,120}\b0\b/i,
  "validator matrix must include mixed-sign addition",
);
assert.match(
  validatorText,
  /```(?:bash|sh|ts|js|python)?[\s\S]*(?:npm|node|tsx|python|bash|printf|echo)[\s\S]*```|`[^`]*(?:npm|node|tsx|python|bash|printf|echo)[^`]*`/i,
  "validator artifact must embed executable commands or concrete test-file contents",
);
assert.doesNotMatch(
  validatorText,
  /Key executable commands are embedded in:\s*\n- `rct-eval\/round-1\/validator-plan\.md`/i,
  "validator artifact must not replace embedded commands with a self-reference",
);
```

Expected RED on current artifacts:
- missing exact `git diff --exit-code` in Developer artifact.
- missing concrete Validator matrix/commands.

## Minimal prompt changes
Update `rct-eval.ts` only after the RED test exists.

### Developer prompt (`rct-eval.ts:156`)
Append to the Developer “Return:” requirements:

```text
- required git proof, using the exact public commands when requested by intake: record `git status --short` with observed output and record `git diff --exit-code` with exit code plus stdout/stderr summary. Do not substitute `git diff --name-only`, `git diff --stat`, or a scoped diff check for `git diff --exit-code`.
```

### Validator prompt (`rct-eval.ts:164`)
Replace/extend the final Validator task sentence with:

```text
Return a concrete validation artifact, not a summary. Embed the actual test matrix in this artifact with columns such as id, purpose, input, expected output, and exact command/test file. Embed executable shell commands or complete test-file contents directly in this artifact. Do not claim commands are embedded elsewhere or refer only to this artifact path.
```

## Validation commands
Run after applying the test, verify RED against current dry-run:

```bash
RCT_EVAL_DRY_RUN_ROOT=/Users/mikhail/rct-eval npm run test:dry-run
```

Run after prompt fix and regenerating a dry-run artifact set, verify GREEN:

```bash
RCT_EVAL_DRY_RUN_ROOT=<new-dry-run-root> npm run test:dry-run
npm run validate
```

Manual artifact spot-checks for the regenerated run:

```bash
sed -n '1,120p' <new-dry-run-root>/rct-eval/round-1/developer-handoff.md
sed -n '1,180p' <new-dry-run-root>/rct-eval/round-1/validator-plan.md
```

Pass criteria:
- Developer handoff contains exact `git status --short` and exact `git diff --exit-code` proof with observed result/exit code.
- Validator plan contains concrete matrix rows and executable commands/test-file contents in the artifact itself.
- No source/config/test files changed in dry-run artifacts except expected rct-eval outputs.
