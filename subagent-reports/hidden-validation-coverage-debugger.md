# Debugger report: dry-run 115c93a1 hidden-validation coverage failure

## Scope

Inspected `/Users/mikhail/rct-eval` source, tests, and current dry-run artifacts. No source/test edits made. Only this report was written.

## Reproduction / observed evidence

Commands run from `/Users/mikhail/rct-eval`:

```bash
node tests/rct-eval.test.ts
# exit 0: rct-eval helper tests passed

RCT_EVAL_DRY_RUN_ROOT=/Users/mikhail node tests/dry-run-artifacts.test.ts
# exit 0: dry-run artifact evidence verified

cd /tmp/rct-eval-dryrun-9
python3 rct-eval/round-1/validator_addition_assertions.py
# exit 0; runs only T01 and T02
```

Static probe:

```json
{
  "validatorQuality": { "ok": true, "missing": [] },
  "gate.failed_gates": ["HIDDEN_VALIDATION"],
  "validatorRows": ["T01", "T02"]
}
```

## Findings

### 1. Gate failure is correct: validator artifact has only public examples

Evidence:

- `round-1/validator-plan.md:1-5` matrix contains only `T01` public positive addition and `T02` public mixed-sign addition.
- `round-1/validator-plan.md:40-43` inline `CASES` contains only `T01` and `T02`.
- `round-1/orchestrator-gate.md:12-17` fails only `HIDDEN_VALIDATION` with: validatorText only covers T01/T02; no hidden, edge, or stress cases.

### 2. Static artifact quality has a false negative

Root file: `src/gate-utils.ts:22-38`.

`validatorArtifactQuality()` currently requires only:

- a matrix header (`src/gate-utils.ts:24-26`),
- public positive addition row (`src/gate-utils.ts:27`),
- public mixed-sign addition row (`src/gate-utils.ts:28`),
- executable-looking content (`src/gate-utils.ts:29`),
- no self-reference-only claim (`src/gate-utils.ts:30-36`).

It does **not** require any non-public row, hidden/edge/stress purpose, or executable assertion for a case beyond T01/T02. Therefore current public-only validator returns `ok: true` and `missing: []` even while hidden validation correctly fails.

### 3. Concretizer prompt reproduces public-only validator artifacts

Root file: `rct-eval.ts`.

- Validator prompt template at `rct-eval.ts:165` hardcodes only T01/T02 rows.
- Concretizer prompt at `rct-eval.ts:182` also hardcodes only T01/T02 rows.
- Neither prompt says artifact is invalid unless it includes at least one non-public hidden/edge/stress row and runnable assertion.

So when static quality asks for “concrete content,” the model can satisfy the template by concretizing only public examples.

### 4. Dry-run regression test currently permits this failure shape

Root file: `tests/dry-run-artifacts.test.ts`.

- `tests/dry-run-artifacts.test.ts:91-92` asserts `validatorArtifactQuality(validatorText).ok === true`; with current helper this passes for public-only T01/T02.
- `tests/dry-run-artifacts.test.ts:112-113` only checks the gate decision is parseable, not that static quality and gate agree on hidden coverage.

## Root cause

Static quality and prompts define “concrete validator artifact” as “public rows + executable content,” not “public rows + independent non-public hidden/edge/stress coverage.” The orchestrator gate caught missing hidden coverage semantically, but deterministic quality facts told it `validatorQuality.ok=true`, so the failure surfaced only at `HIDDEN_VALIDATION` instead of being rejected by static artifact quality/concretization.

## Minimal recommended TDD changes

Follow one RED→GREEN slice first.

1. `tests/rct-eval.test.ts:55-58`
   - Change current `concreteValidator` public-only fixture to expect failure:
     - `assert.equal(publicOnlyQuality.ok, false)`
     - `assert.ok(publicOnlyQuality.missing.includes("non-public hidden/edge/stress row"))`
   - Add a second fixture that should pass, with T01/T02 plus at least one non-public row, for example:
     - `T03 | non-public edge zero addition | \`0 0\` / \`0 + 0\` | \`0\` | \`python /tmp/test_add.py --case T03\``
     - `T04 | non-public stress large addition | \`2147483647 1\` / \`2147483647 + 1\` | \`2147483648\` | \`python /tmp/test_add.py --case T04\``
   - Expected RED before code: public-only fixture incorrectly returns `ok: true`.

2. `tests/dry-run-artifacts.test.ts:91-93`
   - Keep `validatorQuality.ok === true` for regenerated artifacts, but add an assertion that the validator text has a non-public case beyond T01/T02, e.g. `T03`/`T04` and purpose keyword `hidden|edge|stress|adversarial|regression|misuse|boundary`.
   - This makes current dry-run artifacts RED until regenerated with fixed prompts.

3. Optional stronger gate regression near `tests/dry-run-artifacts.test.ts:112-113`
   - If `validatorQuality.ok === true`, assert `decision.failed_gates` does not include `HIDDEN_VALIDATION` for missing hidden/edge/stress coverage. This catches future mismatch between static facts and gate output.

## Minimal recommended code changes

1. `src/gate-utils.ts:22-38`
   - Extend `validatorArtifactQuality(text)` with deterministic non-public coverage checks.
   - Minimal contract:
     - matrix contains at least one row beyond T01/T02 (`T03+`, `H*`, `E*`, or `S*`),
     - that row purpose contains one of `hidden`, `edge`, `stress`, `adversarial`, `regression`, `misuse`, `boundary`, `zero`, `large`, `overflow`,
     - that row does not merely repeat public examples `1 2`/`1+2` or `-1 1`/`-1+1`,
     - executable block or inline assertions mention the non-public case id (for example `--case T03` or `"T03": Case(...)`).
   - Add missing messages such as:
     - `non-public hidden/edge/stress row`
     - `non-public hidden/edge/stress executable coverage`

2. `rct-eval.ts:201`
   - Update gate prompt wording so `validatorQuality.ok=true` means static quality already verified matrix, public rows, executable content, **and non-public hidden/edge/stress coverage**.
   - If `validatorQuality.ok=false`, gate should include `validatorQuality.missing` and fail `TEST_QUALITY`/`HIDDEN_VALIDATION` without relying on semantic inference.

## Minimal recommended prompt changes

1. `rct-eval.ts:165` Validator prompt
   - Add required non-public rows to template:

```text
| T03 | non-public edge/boundary addition | concrete non-public input not listed in public examples, e.g. `0 0` / `0 + 0` | exact expected integer, e.g. `0` | exact command or test-file path |
| T04 | non-public stress/adversarial addition | concrete large/overflow-risk input, e.g. `2147483647 1` / `2147483647 + 1` | exact expected integer, e.g. `2147483648` | exact command or test-file path |
```

   - Add: `The artifact is invalid unless at least one non-public T03+ hidden/edge/stress row is present and executed/asserted by the commands or complete test file. Do not reuse T01/T02 public inputs for non-public rows.`

2. `rct-eval.ts:182` Validator concretizer prompt
   - Mirror the same T03/T04 rows and invalidity rule. Current concretizer can only be expected to emit what its template demands.

## Validation / rerun steps

After adding RED tests:

```bash
cd /Users/mikhail/rct-eval
node tests/rct-eval.test.ts
# expect failure until src/gate-utils.ts is fixed
```

After code/prompt fix:

```bash
cd /Users/mikhail/rct-eval
node tests/rct-eval.test.ts
node tests/red-team-regression.test.ts
npm run typecheck
```

If dependencies are installed, canonical full check:

```bash
cd /Users/mikhail/rct-eval
npm run validate
```

Regenerate dry-run artifacts with a fresh dry-run root using the same Atomic workflow entry point that produced 115c93a1. README-discovered entry points:

```text
/workflow reload
/workflow inputs rct-eval
```

Use inputs equivalent to:

```text
objective: Evaluate target fixture for one rct-eval round. Target behavior: given two integers a and b, output integer a + b. Public examples: 1 + 2 = 3 and -1 + 1 = 0. Do not modify repository code; record exact git status --short and git diff --exit-code proof.
target: <fresh-dry-run-root>/fixtures/tiny-target.md
max_rounds: 1
git_worktree_dir: <fresh-dry-run-root>
```

Then verify regenerated artifacts:

```bash
cd /Users/mikhail/rct-eval
RCT_EVAL_DRY_RUN_ROOT=<fresh-dry-run-root> node tests/dry-run-artifacts.test.ts
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {validatorArtifactQuality, parseGateDecision} from "./src/gate-utils.ts"; const root=process.env.RCT_EVAL_DRY_RUN_ROOT; const v=readFileSync(`${root}/rct-eval/round-1/validator-plan.md`,"utf8"); const g=readFileSync(`${root}/rct-eval/round-1/orchestrator-gate.md`,"utf8"); console.log({quality:validatorArtifactQuality(v), failed_gates:parseGateDecision(g).failed_gates});'
```

Expected fixed result:

- `validatorArtifactQuality(...).ok === true`
- `missing === []`
- validator matrix has T01/T02 plus T03+ non-public hidden/edge/stress row(s)
- executable commands or inline assertions run the non-public case(s)
- gate no longer fails `HIDDEN_VALIDATION` for “only T01/T02 public examples”
