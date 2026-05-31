# Debugger report: dry-run 7627af2e Validator artifact concreteness failure

## Scope

Inspected `/Users/mikhail/rct-eval` artifacts and workflow source. No source/test edits made. The only write from this task is this report.

## Reproduction

From `/Users/mikhail/rct-eval`:

```bash
RCT_EVAL_DRY_RUN_ROOT=/Users/mikhail npx --no-install tsx tests/dry-run-artifacts.test.ts
```

Observed: exit `1`. First failing assertion is `validator artifact must include a concrete test matrix` from `tests/dry-run-artifacts.test.ts:91-95`.

Control command:

```bash
npm run validate
```

Observed: exit `0`. Source/unit validation passes because it does not regenerate or inspect this failed dry-run artifact set.

## Findings

### 1. Developer exact git proof is fixed; current failure is Validator concreteness

Evidence:

- `round-1/developer-handoff.md:17-28` records exact `git status --short` and `git diff --exit-code`, with exit code/stdout/stderr.
- `round-1/orchestrator-gate.md:5-9` passes `IMPLEMENTATION_PUBLIC_CHECKS`.
- `round-1/orchestrator-gate.md:11-17` fails only `TEST_QUALITY` and `HIDDEN_VALIDATION` because Validator artifact is summary-only.

### 2. Validator artifact claims concrete content but does not contain it

Evidence:

- `round-1/validator-plan.md:6-9` says it is a concrete red-team artifact and says matrix/code are embedded.
- `round-1/validator-plan.md:11-13` lists checks run, not test cases.
- `round-1/validator-plan.md:15-21` contains only git proof text, not validation commands or test code.
- `round-1/validator-plan.md:23-26` lists residual risks.
- Whole file is 26 lines. It has no markdown table with `id/input/expected`, no `1 + 2 -> 3` row, no `-1 + 1 -> 0` row, and no executable hidden-test code block.

The manifest seals that exact weak artifact:

- `artifact-manifest.json:37-50` records `kind: "validator-plan"`, path `rct-eval/round-1/validator-plan.md`, dependency only on intake, and sha256 `aea3973...`.

### 3. Prompt was strengthened, but only as prose; no code enforces the artifact contract

Current Validator prompt is at `rct-eval.ts:158-165`. It says:

- return concrete artifact, not summary;
- embed actual test matrix;
- embed shell commands or complete test-file contents;
- do not self-reference.

The model still produced a summary that *claimed* compliance. That is expected failure mode for prompt-only constraints: `outputMode: "file-only"` accepts whatever final file the task writes, and the workflow immediately seals it at `rct-eval.ts:172-175`. There is no postcondition check between `validatorArtifactPath` creation at `rct-eval.ts:169-170` and manifest/seal/gate consumption at `rct-eval.ts:172-184`.

### 4. Fresh-role tasks receive artifact paths, not guaranteed artifact contents

The Validator prompt gives only `Intake artifact: ${intakeArtifactPath}` at `rct-eval.ts:164`; it does not inline the intake text. The gate prompt similarly gives paths at `rct-eval.ts:184`, while `previous` at `rct-eval.ts:183` contains JSON metadata/paths, not the Developer/Validator file contents or static quality facts.

So the workflow relies on agents voluntarily opening paths and obeying prose. This is weaker than the artifact contract the tests enforce at `tests/dry-run-artifacts.test.ts:91-110`.

## Root cause

Primary root cause: Validator artifact concreteness is specified only in natural-language prompt text. The workflow has no deterministic validator-artifact postcondition, no retry/concretization path, and no structured template that must be filled before sealing the artifact.

Secondary root cause: role prompts and the gate pass file paths instead of inlining the relevant artifact contents/static facts. With `context: "fresh"`, the task may summarize from the prompt rather than inspect the file contents.

## Minimal recommended TDD changes

Do not weaken `tests/dry-run-artifacts.test.ts:91-110`; it correctly catches this failure.

Add a small public helper test before code changes:

1. In `tests/rct-eval.test.ts` near `tests/rct-eval.test.ts:43-48`, add tests for a new helper such as `validatorArtifactQuality(text)`:
   - rejects the current 26-line summary shape: prose claims embedded matrix/code but no table/cases/code;
   - accepts a minimal artifact containing:
     - markdown matrix header with `id`, `input`, `expected`;
     - row for `1 + 2` or `1 2` expecting `3`;
     - row for `-1 + 1` or `-1 1` expecting `0`;
     - fenced `bash`/`python`/`ts`/`js` code or exact executable commands;
     - no self-reference-only command claim.
2. In `tests/dry-run-artifacts.test.ts:91-115`, replace or supplement duplicated regexes with the helper, so source tests and dry-run artifact tests use the same contract.
3. Add a gate regression after `tests/dry-run-artifacts.test.ts:135`: if `validatorArtifactQuality(validatorText).ok` and Developer proof is valid, `decision.failed_gates` must not include `TEST_QUALITY` or `HIDDEN_VALIDATION`. This catches stale/path-only gate evaluations.

## Minimal recommended code changes

1. Add deterministic artifact-quality helper.
   - File: `src/gate-utils.ts`, after `sha256Text` at `src/gate-utils.ts:16-18`, or a new `src/artifact-quality.ts`.
   - Suggested API:

```ts
export type ArtifactQuality = { ok: boolean; missing: string[] };
export function validatorArtifactQuality(text: string): ArtifactQuality;
```

Checks should mirror current dry-run expectations: concrete matrix, public addition rows, executable commands/test file, and no self-reference-only claim.

2. Use it before the gate.
   - File: `rct-eval.ts`, between `validatorArtifactPath` assignment at `rct-eval.ts:169-170` and `artifacts.push(...)` at `rct-eval.ts:172-175`.
   - Read the Validator file with existing `readTextPath(...)`, compute `validatorArtifactQuality(...)`, and include those facts in gate `previous`.

3. Give the gate actual file contents/facts, not only paths.
   - File: `rct-eval.ts:183`.
   - Replace metadata-only `previous` with JSON containing `developerArtifactPath`, `developerText`, `validatorArtifactPath`, `validatorText` or bounded excerpts, `validatorQuality`, and `artifacts`.

4. Optional but useful: one retry/concretization pass.
   - If `validatorArtifactQuality(...).ok === false`, run a single Validator rewrite task before sealing the final Validator artifact.
   - The rewrite prompt should say the previous Validator artifact failed static contract with exact missing fields and must be rewritten, not summarized.
   - If retry still fails, keep the failed artifact and let gate fail with deterministic `validatorQuality.missing` evidence.

## Minimal prompt change

At `rct-eval.ts:164`, keep current independence/boundary text but replace the generic concreteness paragraph with a required fill-in template. Include literal required headings and minimum rows:

```text
Return exactly these sections in this file:

## Test matrix
| id | purpose | input | expected output | exact command/test file |
| T01 | public positive addition | `1 2` / `1 + 2` | `3` | ... |
| T02 | public mixed-sign addition | `-1 1` / `-1 + 1` | `0` | ... |

## Executable commands
```bash
# runnable commands here
```

## Complete test file or inline assertions
```python
# or bash/ts/js; complete runnable content here
```

The artifact is invalid if it only says these items are embedded, or only refers to `rct-eval/round-1/validator-plan.md`.
```

Also inline the intake contents for Validator, not only the path:

```ts
const intakeText = await readTextPath(intakeArtifactPath, workflowCwd);
```

Then include `Intake contract contents:\n${intakeText}` in the Validator prompt or `previous` payload.

## Validation / rerun commands

Current failure reproduction:

```bash
cd /Users/mikhail/rct-eval
RCT_EVAL_DRY_RUN_ROOT=/Users/mikhail npx --no-install tsx tests/dry-run-artifacts.test.ts
```

Source validation baseline:

```bash
cd /Users/mikhail/rct-eval
npm run validate
```

After implementing TDD/code/prompt changes and regenerating a dry-run artifact set:

```bash
cd /Users/mikhail/rct-eval
npm run validate
RCT_EVAL_DRY_RUN_ROOT=<dry-run-parent-containing-rct-eval-dir> npm run test:dry-run
```

Manual artifact checks after rerun:

```bash
sed -n '1,160p' <dry-run-parent-containing-rct-eval-dir>/rct-eval/round-1/validator-plan.md
sed -n '1,80p' <dry-run-parent-containing-rct-eval-dir>/rct-eval/round-1/orchestrator-gate.md
```

Atomic workflow discovery/rerun entry points from README:

```text
/workflow reload
/workflow inputs rct-eval
```

Rerun with `max_rounds=1`, `target=<dry-run-root>/fixtures/tiny-target.md`, and a fresh `git_worktree_dir=<dry-run-root>`. Then run the dry-run test with `RCT_EVAL_DRY_RUN_ROOT=<dry-run-root>`.

## Expected fixed behavior

- Validator artifact contains visible matrix rows and executable code/commands in the file itself.
- Manifest hash seals that concrete artifact.
- Gate receives deterministic artifact-quality facts and cannot pass/fail based on a stale summary.
- `TEST_QUALITY` and `HIDDEN_VALIDATION` fail only when the concrete artifact contract is actually missing.
