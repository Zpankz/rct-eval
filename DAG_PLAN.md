# `rct-eval` remaining-issues DAG plan

Generated: 2026-05-30
Updated: 2026-05-30

## Final status

MVP hardening DAG complete. Final clean dry run:

- Run ID: `6138d637-2c4c-4992-9cce-aaf082200cfb`
- Workflow cwd: `/tmp/rct-eval-dryrun-10`
- Target: `/tmp/rct-eval-dryrun-10/fixtures/tiny-target.md`
- Verdict: `pass`
- Passed gates: `SPEC_CLARITY`, `VALIDATOR_INDEPENDENCE`, `TEST_QUALITY`, `IMPLEMENTATION_PUBLIC_CHECKS`, `HIDDEN_VALIDATION`, `CONTAMINATION`, `PROGRESS`
- Failed gates: none
- Contamination events: none
- Artifact manifest: `rct-eval/artifact-manifest.json`
- Manifest SHA-256: `9405ebc32613c1954102c2f7930e11519074dc5df4439e4c2b0d92fa194f61aa`

Verification evidence:

```bash
RCT_EVAL_DRY_RUN_ROOT=/tmp/rct-eval-dryrun-10 npm run test:dry-run
npm run validate
# Fresh checkout:
npm ci --ignore-scripts && npm run validate
```

## Tool receipts

- `sgt`: resolved. Found at `/Users/mikhail/Projects/cleanup/skills/bin/sgt` and symlinked to `/Users/mikhail/.local/bin/sgt`; `bd-1kb` closed. For this run, `sgt route run ... --root /Users/mikhail/Projects/cleanup/skills/skillhub` provided progressive-disclosure flow routing.
- Perplexity research used for:
  - Atomic workflow/module-resolution/artifact concerns.
  - Double-blind multi-agent validation best practices: independent validation, artifact isolation, versioned tests, reproducible environments, red-team scenarios, and multi-level metrics.
- `br`: initialized tracking in `/Users/mikhail/rct-eval/.beads/beads.db`.
- `bv`: robot plan/insights/graph run against `/Users/mikhail/rct-eval/.beads`.

## br issue map

| ID | Priority | Title | Role in DAG |
|---|---:|---|---|
| `bd-18k` | P1 | rct-eval: resolve MVP hardening DAG | umbrella epic |
| `bd-1kb` | P0 | Confirm or replace missing sgt CLI dependency | tooling blocker / decision |
| `bd-2b3` | P1 | Package rct-eval into Atomic-discoverable workflow location | first critical path node |
| `bd-3n6` | P1 | Fix TypeScript/Bun workflow typecheck harness | central unlocker |
| `bd-3kp` | P1 | Replace brittle verdict regex with structured gate parsing | gate hardening |
| `bd-3d5` | P1 | Add artifact manifest with hashes and recipient permissions | firewall hardening |
| `bd-1md` | P2 | Turn red-team cases into executable workflow regression harness | red-team executable coverage |
| `bd-2lt` | P2 | Wire br/bv robot governance into rct-eval ops | operational governance |
| `bd-3r2` | P2 | Dry-run rct-eval on a tiny fixture and capture evidence | final validation |

## DAG

```mermaid
graph TD
  A[bd-1kb: Confirm/replace missing sgt CLI]
  B[bd-2b3: Package into Atomic workflow location]
  C[bd-3n6: Fix TS/Bun typecheck harness]
  D[bd-3kp: Structured gate parsing]
  E[bd-3d5: Artifact manifest + permissions]
  F[bd-1md: Executable red-team regression harness]
  G[bd-2lt: br/bv robot governance]
  H[bd-3r2: Dry-run fixture + evidence]
  R[bd-18k: Umbrella hardening epic]

  B --> C
  C --> D
  C --> E
  D --> F
  E --> F
  F --> H
  G --> H

  A -. tooling decision .-> R
  H --> R
```

## bv robot insights applied

`bv --robot-plan` reports **3 actionable / 6 blocked**:

1. `bd-2b3` — highest immediate impact; unblocks `bd-3n6`.
2. `bd-3n6` — central unlocker; unblocks `bd-3kp` and `bd-3d5`, and enables parallel work.
3. `bd-2lt` — independent governance track; unblocks final dry run with `bd-1md`.

`bv --robot-insights` identifies:

- Bottlenecks: `bd-1md`, `bd-3n6`, `bd-3d5`, `bd-3kp`.
- Keystones: `bd-2b3`, `bd-3n6`, `bd-3d5`, `bd-3kp`.
- Articulation points: `bd-1md`, `bd-3n6`, `bd-3r2`.
- Critical path: `bd-2b3 → bd-3n6 → bd-3d5 → bd-1md → bd-3r2`.
- No dependency cycles detected: graph is a proper DAG.

## Execution plan

All tracks are complete; retained below as historical DAG execution record.

### Track A — tooling decision

**Issue:** `bd-1kb` — closed.

- `sgt --help` works from PATH.
- Source binary: `/Users/mikhail/Projects/cleanup/skills/bin/sgt`.
- PATH symlink: `/Users/mikhail/.local/bin/sgt`.

### Track B — Atomic workflow viability

**Issue order:** `bd-2b3 → bd-3n6` — closed.

Completed:

1. Added Atomic package metadata in `package.json`.
2. Added `.atomic/workflows/rct-eval.ts` as a tiny wrapper that re-exports canonical `../../rct-eval.ts` to avoid divergent copies while preserving relative helper imports.
3. Registered the workflow in this Atomic session via `/Users/mikhail/.atomic/agent/extensions/workflow/config.json`.
4. Replaced the typecheck harness with local ambient `@bastani/workflows` declarations, ES2024 settings, and declared dev dependencies.
5. Added repeatable validation: `npm run validate`.
6. Verified fresh-copy validation with `npm ci --ignore-scripts && npm run validate`; standalone smoke explicitly skips if Atomic host SDK is absent.
7. Verified `/workflow inputs rct-eval` lists `objective`, `target`, `max_rounds`, `base_branch`, and `git_worktree_dir`.

### Track C — safety hardening

**Issue order:** `bd-3kp` and `bd-3d5` in parallel after `bd-3n6` — implemented; review pending.

Implemented:

- `bd-3kp`: replaced regex verdict detection with fail-closed `parseGateDecision()` structured parsing in `src/gate-utils.ts`.
  - Parses exact `verdict`, `passed_gates`, `failed_gates`, `contamination_events`, `failure_summary`, and `debugger_context`.
  - Any parse failure becomes `inconclusive` with `STRUCTURED_GATE_PARSE`, never `pass`.
  - Incomplete pass JSON such as `{ "verdict": "pass" }` is rejected.
  - Gate parsing reads the file-only gate artifact before falling back to `gate.text`.
- `bd-3d5`: added artifact sealing and manifest persistence.
  - Manifest path: `rct-eval/artifact-manifest.json`.
  - Artifact metadata includes role, round, recipients, dependencies, leak risk, hashes when readable, and paths.
  - Result returns `artifact_manifest_sha256`.
- Validation: local `npm run validate` and fresh-copy `npm ci --ignore-scripts && npm run validate` pass.

### Track D — red-team executable coverage

**Issue:** `bd-1md` — closed.

Completed:

- Converted `red-team-cases.json` into executable regression checks.
- Added dry-run artifact verifier for manifest hashes, role-boundary reporting, exact git proof, concrete Validator matrix, executable coverage, hidden/edge/stress rows, and parseable gate output.
- Added helper regressions for fail-closed gate parsing and Validator artifact quality.

### Track E — governance and final dry run

**Issue order:** `bd-2lt → bd-3r2` plus `bd-1md → bd-3r2` — complete.

Completed:

- Documented br/bv governance commands in `README.md`.
- Ran clean git-backed dry run `6138d637-2c4c-4992-9cce-aaf082200cfb` on tiny fixture.
- Captured `pass` verdict with no contamination and verified artifact manifest hashes.
- Verified local validation and fresh-checkout validation.

## Final robot sequence

```bash
cd /Users/mikhail/rct-eval
br --db .beads/beads.db list
bv --db .beads --robot-plan -f json
bv --db .beads --robot-insights -f json
```

Expected result after closeout: no remaining open DAG issues.
