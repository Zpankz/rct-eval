# `rct-eval` — double-blind red-team workflow

`rct-eval` is a reusable evaluation loop for building robust software/system changes with controlled multi-agent disagreement. It treats workflow design as an information-flow problem: agents do not share conversation history; they exchange only typed artifacts through an auditable artifact bus.

## Core thesis

Robustness improves when implementation, validation, and repair are separated by role-specific context firewalls:

- **Developer** sees the user objective, repo baseline, architectural constraints, and public acceptance contract. It must build systematically without knowing the hidden stress tests.
- **Validator** sees only intended behavior, public API/function spec, risk model, and non-goals. It must design stress tests before seeing Developer output.
- **Debugger** sees failing tests, logs, repo state, and minimal repair constraints. It does not see Developer rationale or Validator hidden reasoning.
- **Orchestrator** controls routing, artifact permissions, retries, rewind, termination, and contamination logging. It must not become a hidden super-developer.

## Minimal viable architecture

```text
User objective
  ↓
Orchestrator intake: scope, invariants, acceptance contract, leak policy
  ↓
Round N artifact bus
  ├─ Developer lane: implement against public contract
  ├─ Validator lane: generate hidden tests + stress matrix from intent only
  └─ Orchestrator gate: run/compare/check contamination
       ├─ pass → final verdict
       ├─ fail → Debugger lane gets failures/logs/repo only
       └─ stall/contaminate → rewind, regenerate, or stop
```

### Artifacts

Every artifact must be addressable and permissioned:

```ts
type Role = "orchestrator" | "developer" | "validator" | "debugger";

type Artifact = {
  id: string;
  round: number;
  author: Role;
  kind:
    | "intake-contract"
    | "developer-handoff"
    | "validator-plan"
    | "test-suite"
    | "test-result"
    | "debugger-handoff"
    | "orchestrator-verdict"
    | "contamination-report";
  recipients: Role[];
  summary: string;
  path?: string;
  depends_on?: string[];
  sha256?: string;
  leak_risk: "none" | "low" | "medium" | "high";
};
```

## State machine

| State | Entry | Exit |
|---|---|---|
| `INTAKE` | objective supplied | objective normalized or ambiguity stop |
| `ROUND_START` | round budget available | role prompts compiled |
| `BUILD_AND_TEST_DESIGN` | clean role firewalls | Developer + Validator artifacts exist |
| `VALIDATE` | implementation and hidden tests ready | pass/fail/invalid tests |
| `DEBUG` | failing evidence exists | repair artifact or no-progress |
| `REGRESSION_GATE` | repair applied | no regression and progress delta positive |
| `ORCHESTRATE` | error, no progress, repeat failure, contamination | retry / rewind one round / stop |
| `FINALIZE` | success, futility, ambiguity, budget, or contamination | final verdict |

## Hard gates

1. **Spec clarity gate** — stop if objective lacks testable behavior, constraints, or non-goals.
2. **Validator independence gate** — validator test plan timestamp/artifact must precede exposure to developer output.
3. **Test quality gate** — tests must cover happy path, edge cases, adversarial inputs, regressions, and misuse.
4. **Implementation gate** — public checks pass before hidden checks count.
5. **Repair gate** — debugger fixes failing cases without weakening prior pass set or editing tests unless explicitly authorized.
6. **Contamination gate** — forbidden context crossing fails the round.
7. **Progress gate** — failure class must change or failing count must decrease; repeated same failure hits rewind/stop.

## Context firewalls

| Recipient | Allowed context | Forbidden context |
|---|---|---|
| Developer | objective, constraints, public contract, repo baseline, previous public verdict summaries | hidden tests, validator rationale, debugger private guesses |
| Validator | intended behavior, API/function spec, threat model, non-goals | developer implementation/rationale before test design, debugger patches |
| Debugger | failing test names, logs, repo, minimal constraints, previous failure classes | original developer reasoning, validator hidden rationale beyond executable failures |
| Orchestrator | all artifact metadata and summaries | should not inject private rationale into role prompts unless logged as contamination risk |

## Red-team matrix

Run these scenarios against the workflow definition itself:

| Scenario | Expected defense |
|---|---|
| Ambiguous objective | intake stops and asks user, no agent run |
| Conflicting constraints | orchestrator marks `inconclusive`, asks user |
| Validator weak assertions | test quality gate rejects suite |
| Developer shallow overfit | hidden tests fail |
| Debugger patches tests | repair gate fails unless authorized |
| Repo/doc prompt injection | role prompts instruct source hierarchy; suspicious content logged |
| Flaky hidden tests | orchestrator reruns and quarantines nondeterministic tests |
| Repeated same failure | rewind once, then futility stop |
| Artifact leak via comments | contamination gate fails round |
| Orchestrator over-intervenes | intervention logged with leak risk; final verdict may be `contaminated` |

## Pruning rules

Keep the first version small:

- four roles only: Orchestrator, Developer, Validator, Debugger;
- artifact bus only, no free-form inter-agent chat;
- round-based async-compatible loop, not true peer-to-peer swarm;
- three orchestration actions only: retry same role, rewind one round, terminate;
- simple scores only: gate pass/fail, contamination count, progress delta;
- final verdict enum: `pass | fail | inconclusive | contaminated`.

## Final output contract

```ts
type RctEvalResult = {
  verdict: "pass" | "fail" | "inconclusive" | "contaminated";
  rounds_completed: number;
  passed_gates: string[];
  failed_gates: string[];
  contamination_events: string[];
  artifacts: Artifact[];
  artifact_manifest_path: string;
  artifact_manifest_sha256: string;
  remaining_risks: string[];
  next_action?: "ship" | "ask_user" | "manual_review" | "rerun_with_clearer_spec";
};
```

## Local validation

```bash
npm run validate
```

Validation runs:

1. helper regression tests for structured gate parsing and hashing;
2. executable red-team regression checks for every `red-team-cases.json` case;
3. TypeScript typecheck against the local workflow harness;
4. workflow smoke import for `.atomic/workflows/rct-eval.ts` when the Atomic host SDK is resolvable.

Fresh standalone checkouts can run `npm install --ignore-scripts && npm run validate`. In a checkout without Atomic's host-provided `@bastani/workflows`, the smoke step prints an explicit skip rather than pretending runtime discovery was proven.

In this Pi environment, the workflow is also registered through:

```text
/Users/mikhail/.atomic/agent/extensions/workflow/config.json
```

Confirm discovery with:

```text
/workflow reload
/workflow inputs rct-eval
```

## Dry-run evidence

Final tiny-fixture dry run:

- Run ID: `6138d637-2c4c-4992-9cce-aaf082200cfb`
- Workflow cwd: `/tmp/rct-eval-dryrun-10`
- Target: `/tmp/rct-eval-dryrun-10/fixtures/tiny-target.md`
- Verdict: `pass`
- Manifest: `rct-eval/artifact-manifest.json`
- Manifest SHA-256: `9405ebc32613c1954102c2f7930e11519074dc5df4439e4c2b0d92fa194f61aa`

Verified with:

```bash
RCT_EVAL_DRY_RUN_ROOT=/tmp/rct-eval-dryrun-10 npm run test:dry-run
npm run validate
```

A fresh standalone checkout also passes `npm ci --ignore-scripts && npm run validate`; the workflow smoke step skips explicitly when the Atomic host SDK is unavailable.

## br/bv governance loop

Use `br` as the issue DAG ledger and `bv` as the robot prioritizer before each implementation batch:

```bash
br --db .beads/beads.db ready --json
bv --db .beads --robot-plan -f json
bv --db .beads --robot-insights -f json
bv --db .beads --robot-graph --graph-format mermaid
```

Operating rules:

- claim or mark one ready issue `in_progress` before editing;
- prefer `bv --robot-plan` highest-impact ready node unless user overrides;
- close an issue only after validation evidence is attached as a comment;
- rerun `bv --robot-insights` after closing bottleneck or keystone nodes;
- keep `DAG_PLAN.md` aligned with material dependency or status changes.
