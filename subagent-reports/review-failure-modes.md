# Failure-mode review: rct-eval current changes

Scope: inspect-only review of workflow discovery, `parseGateDecision` fail-closed behavior, artifact manifest writing, and npm validation. No source edits made.

## Blocker 1 — Fresh npm validation is not reproducible

**Root cause:** `rct-eval.ts` and `.atomic/workflows/rct-eval.ts` import `@bastani/workflows`, but `package.json` declares only `tsx` and `typescript` in `devDependencies`. Local `npm run validate` passes because this machine has `@bastani/workflows` available from an ancestor/global install, not from this package.

**Evidence:**

- Current repo: `npm run validate` exits 0.
- Current repo dependency check: `npm ls --depth=0 tsx typescript @bastani/workflows` reports `(empty)` because no local install is present.
- Fresh-copy repro:
  ```bash
  rm -rf /tmp/rct-eval-clean
  mkdir -p /tmp/rct-eval-clean
  cp -R /Users/mikhail/rct-eval/. /tmp/rct-eval-clean/
  cd /tmp/rct-eval-clean
  npm install --ignore-scripts
  npm run validate
  ```
  Fails during helper test import:
  ```text
  Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@bastani/workflows' imported from /private/tmp/rct-eval-clean/rct-eval.ts
  ```

**Impact:** CI or another machine can fail before tests/typecheck/smoke reach workflow behavior. Local validation gives false confidence.

**Proposed fix:** declare `@bastani/workflows` as an explicit dependency/devDependency/peerDependency with install instructions appropriate to Atomic packaging. If it is host-provided only, split testable helpers into a module that does not import the workflow SDK, and make smoke validation explicitly check host SDK availability.

## Blocker 2 — `parseGateDecision` can false-pass incomplete structured JSON

**Root cause:** `parseGateObject` only requires a valid `verdict`. Missing required fields are silently coerced to empty arrays/strings at `rct-eval.ts:83-95`.

**Repro:** with a stubbed `@bastani/workflows` in a temp copy:

```bash
cd /tmp/rct-eval-clean
npm exec --no-install -- tsx --eval 'import {parseGateDecision} from "./rct-eval.ts"; console.log(JSON.stringify(parseGateDecision("{\"verdict\":\"pass\"}")))'
```

Observed:

```json
{"verdict":"pass","passed_gates":[],"failed_gates":[],"contamination_events":[],"failure_summary":"","debugger_context":""}
```

**Impact:** A malformed gate response containing only `{ "verdict": "pass" }` bypasses fail-closed parsing and terminates workflow as pass at `rct-eval.ts:260-263`, with no gate evidence.

**Proposed fix:** make schema validation strict: require all required keys with correct types; require arrays to be arrays of strings; require `failure_summary` and `debugger_context` strings; for `pass`, require meaningful `passed_gates` and empty `failed_gates`/`contamination_events`. Any schema miss should return `STRUCTURED_GATE_PARSE` inconclusive.

## Non-blocker checks

- Workflow file discovery/import smoke currently passes in this environment:
  ```bash
  cd /Users/mikhail/rct-eval && npm run validate
  ```
  Output includes `{"loaded":true,"name":"rct-eval"...}`.
- Config registration points at existing file: `/Users/mikhail/.atomic/agent/extensions/workflow/config.json` maps `rct-eval` to `/Users/mikhail/rct-eval/.atomic/workflows/rct-eval.ts`.
- `outputMode: "file-only"` gate parsing appears addressed in current code: `rct-eval.ts:250` reads `gateArtifactPath` before falling back to `gate.text`.
- Artifact manifest write now returns `artifact_manifest_sha256` (`rct-eval.ts:143-147`, `288-299`). No manifest write blocker found in static review.
