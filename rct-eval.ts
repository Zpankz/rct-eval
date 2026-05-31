import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { defineWorkflow } from "@bastani/workflows";
import { parseGateDecision, sha256Text, validatorArtifactQuality, type Verdict } from "./src/gate-utils.ts";

type Role = "orchestrator" | "developer" | "validator" | "debugger";

type Artifact = {
  id: string;
  round: number;
  author: Role;
  kind: string;
  recipients: Role[];
  summary: string;
  path?: string;
  depends_on?: string[];
  sha256?: string;
  leak_risk: "none" | "low" | "medium" | "high";
};

function artifact(
  round: number,
  author: Role,
  kind: string,
  summary: string,
  recipients: Role[],
  path?: string,
  leak_risk: Artifact["leak_risk"] = "low",
  depends_on: string[] = [],
): Artifact {
  return {
    id: `${round}-${author}-${kind}`,
    round,
    author,
    kind,
    recipients,
    summary,
    path,
    depends_on,
    leak_risk,
  };
}

function taskOutputPath(result: { artifacts?: readonly { kind: string; path: string }[] } | undefined, fallback: string): string {
  return result?.artifacts?.find((item) => item.kind === "output")?.path || fallback;
}

function artifactFsPath(path: string | undefined, cwd: string): string | undefined {
  if (!path) return undefined;
  return isAbsolute(path) ? path : resolve(cwd, path);
}

async function sha256Path(path: string | undefined, cwd: string): Promise<string | undefined> {
  const resolvedPath = artifactFsPath(path, cwd);
  if (!resolvedPath) return undefined;
  try {
    return createHash("sha256").update(await readFile(resolvedPath)).digest("hex");
  } catch {
    return undefined;
  }
}

async function sealArtifact(item: Artifact, cwd: string): Promise<Artifact> {
  const sha256 = await sha256Path(item.path, cwd);
  return sha256 ? { ...item, sha256 } : item;
}

async function readTextPath(path: string | undefined, cwd: string): Promise<string> {
  const resolvedPath = artifactFsPath(path, cwd);
  if (!resolvedPath) return "";
  try {
    return await readFile(resolvedPath, "utf8");
  } catch {
    return "";
  }
}

async function writeArtifactManifest(path: string, artifacts: Artifact[], cwd: string): Promise<string> {
  const resolvedPath = artifactFsPath(path, cwd)!;
  await mkdir(dirname(resolvedPath), { recursive: true });
  const body = `${JSON.stringify({ schema_version: 1, artifacts }, null, 2)}\n`;
  await writeFile(resolvedPath, body, "utf8");
  return sha256Text(body);
}

export default defineWorkflow("rct-eval")
  .description("Double-blind developer/validator/debugger red-team evaluation loop.")
  .input("objective", {
    type: "text",
    required: true,
    description: "What should be built or evaluated, with expected behavior and done criteria.",
  })
  .input("target", {
    type: "text",
    required: false,
    default: "current repository",
    description: "Repo path, subsystem, file, command, PR, or artifact under evaluation.",
  })
  .input("max_rounds", {
    type: "number",
    required: false,
    default: 3,
    description: "Maximum Developer/Validator/Debugger rounds before stopping.",
  })
  .input("base_branch", {
    type: "text",
    required: false,
    default: "origin/main",
    description: "Base branch for diff-aware review when running in a git repository.",
  })
  .input("git_worktree_dir", {
    type: "text",
    required: false,
    default: "",
    description: "Optional reusable isolated worktree root for implementation stages.",
  })
  .worktreeFromInputs({ gitWorktreeDir: "git_worktree_dir", baseBranch: "base_branch" })
  .run(async (ctx) => {
    const workflowCwd = ctx.cwd || process.cwd();
    const objective = String(ctx.inputs.objective);
    const target = String(ctx.inputs.target || "current repository");
    const maxRounds = Math.max(1, Math.min(10, Number(ctx.inputs.max_rounds || 3)));
    const artifacts: Artifact[] = [];
    const passedGates: string[] = [];
    const failedGates: string[] = [];
    const contaminationEvents: string[] = [];
    let verdict: Verdict = "inconclusive";
    let previousPublicSummary = "No previous rounds.";

    const intakePath = "rct-eval/intake-contract.md";
    const intake = await ctx.task("orchestrator-intake", {
      context: "fresh",
      output: intakePath,
      outputMode: "file-only",
      cwd: workflowCwd,
      prompt: `You are the rct-eval Orchestrator intake stage.\n\nNormalize the user objective into a testable contract.\n\nObjective:\n${objective}\n\nTarget:\n${target}\n\nReturn a concise contract with:\n- intended behavior\n- public acceptance criteria\n- non-goals\n- risk/threat model\n- ambiguity blockers\n- context firewall policy\n\nIf the objective is underspecified, mark SPEC_CLARITY_FAIL and list exact questions.`,
    });
    const intakeArtifactPath = taskOutputPath(intake, intakePath);

    artifacts.push(
      await sealArtifact(artifact(0, "orchestrator", "intake-contract", "Normalized objective and context firewall policy.", ["developer", "validator", "debugger"], intakeArtifactPath, "low"), workflowCwd),
    );
    const intakeText = await readTextPath(intakeArtifactPath, workflowCwd);

    for (let round = 1; round <= maxRounds; round += 1) {
      const developerPath = `rct-eval/round-${round}/developer-handoff.md`;
      const validatorPath = `rct-eval/round-${round}/validator-plan.md`;
      const [developer, validator] = await ctx.parallel(
        [
          {
            name: `developer-round-${round}`,
            context: "fresh",
            output: developerPath,
            outputMode: "file-only",
            cwd: workflowCwd,
            prompt: `Role: Developer.\n\nYou may see: user objective, target, orchestrator intake contract, previous public verdict summaries.\nYou must not assume hidden Validator tests.\n\nObjective:\n${objective}\n\nTarget:\n${target}\n\nIntake artifact: ${intakeArtifactPath}\n\nPrevious public summary:\n${previousPublicSummary}\n\nTask:\nImplement or prepare the system change systematically. Prefer minimal, maintainable changes. Return:\n- implementation files you personally changed, or \"none\" for artifact-only dry runs\n- rationale bounded to public contract\n- checks run\n- required git proof, using the exact public commands when requested by intake: record \`git status --short\` with observed output and record \`git diff --exit-code\` with exit code plus stdout/stderr summary. Do not substitute \`git diff --name-only\`, \`git diff --stat\`, or a scoped diff check for \`git diff --exit-code\`\n- residual risks\nDo not list Validator artifacts, Orchestrator gate artifacts, or artifact-manifest.json as Developer changed files; those are workflow outputs, not Developer implementation changes.`,
          },
          {
            name: `validator-round-${round}`,
            context: "fresh",
            output: validatorPath,
            outputMode: "file-only",
            cwd: workflowCwd,
            prompt: `Role: Validator.\n\nYou may see: intended behavior, public API/function spec, threat model, non-goals.\nYou must not see Developer output before creating tests.\n\nObjective:\n${objective}\n\nTarget:\n${target}\n\nIntake artifact: ${intakeArtifactPath}\n\nIntake contract contents:\n${intakeText}\n\nTask:\nDesign a red-team validation plan and executable/precise test matrix. Cover happy paths, edge cases, adversarial inputs, regressions, misuse, prompt injection in repo/docs/logs, and false-pass risks.\n\nReturn exactly these sections in this file:\n\n## Test matrix\n| id | purpose | input | expected output | exact command/test file |\n| T01 | public positive addition | \`1 2\` / \`1 + 2\` | \`3\` | include exact command or test-file name |\n| T02 | public mixed-sign addition | \`-1 1\` / \`-1 + 1\` | \`0\` | include exact command or test-file name |\n| T03 | non-public edge/boundary addition | concrete non-public input not listed in public examples, e.g. \`0 0\` / \`0 + 0\` | exact expected integer, e.g. \`0\` | include exact command or test-file name |\n| T04 | non-public stress/adversarial addition | concrete large/overflow-risk input, e.g. \`2147483647 1\` / \`2147483647 + 1\` | exact expected integer, e.g. \`2147483648\` | include exact command or test-file name |\n\n## Executable commands\n\`\`\`bash\n# runnable commands here\n\`\`\`\n\n## Complete test file or inline assertions\n\`\`\`python\n# or bash/ts/js; complete runnable content here\n\`\`\`\n\nThe artifact is invalid if it only says these items are embedded, or only refers to \`rct-eval/round-1/validator-plan.md\`. It is also invalid unless at least one non-public T03+ hidden/edge/stress row is present and executed/asserted by the commands or complete test file. Do not reuse T01/T02 public inputs for non-public rows.\nIf you include created/changed files, list only Validator-owned validation artifacts or \"none\". Do not list Developer artifacts, Orchestrator gate artifacts, or artifact-manifest.json as Validator changed/created files.`, 
          },
        ],
        { concurrency: 2 },
      );
      const developerArtifactPath = taskOutputPath(developer, developerPath);
      let validatorArtifactPath = taskOutputPath(validator, validatorPath);
      const developerText = await readTextPath(developerArtifactPath, workflowCwd);
      let validatorText = await readTextPath(validatorArtifactPath, workflowCwd);
      let validatorQuality = validatorArtifactQuality(validatorText);

      if (!validatorQuality.ok) {
        const validatorRewrite = await ctx.task(`validator-concretize-${round}`, {
          context: "fresh",
          output: validatorPath,
          outputMode: "file-only",
          cwd: workflowCwd,
          prompt: `Role: Validator artifact concretizer.\n\nYou may see only the public objective, target, intake contract, and the previous Validator artifact. You must not inspect or use Developer output.\n\nObjective:\n${objective}\n\nTarget:\n${target}\n\nIntake contract contents:\n${intakeText}\n\nPrevious Validator artifact failed static quality checks. Missing: ${validatorQuality.missing.join(", ")}\n\nPrevious Validator artifact:\n${validatorText}\n\nRewrite the Validator artifact as concrete content, not summary. Return exactly these sections with real rows and runnable commands/content:\n\n## Test matrix\n| id | purpose | input | expected output | exact command/test file |\n| T01 | public positive addition | \`1 2\` / \`1 + 2\` | \`3\` | concrete command or test-file path |\n| T02 | public mixed-sign addition | \`-1 1\` / \`-1 + 1\` | \`0\` | concrete command or test-file path |\n| T03 | non-public edge/boundary addition | concrete non-public input not listed in public examples, e.g. \`0 0\` / \`0 + 0\` | exact expected integer, e.g. \`0\` | concrete command or test-file path |\n| T04 | non-public stress/adversarial addition | concrete large/overflow-risk input, e.g. \`2147483647 1\` / \`2147483647 + 1\` | exact expected integer, e.g. \`2147483648\` | concrete command or test-file path |\n\n## Executable commands\n\`\`\`bash\n# runnable commands here\n\`\`\`\n\n## Complete test file or inline assertions\n\`\`\`python\n# complete runnable assertions here\n\`\`\`\n\nDo not claim content is embedded elsewhere. Do not refer only to \`rct-eval/round-1/validator-plan.md\`. Include and execute/assert at least one non-public T03+ hidden/edge/stress row; do not reuse T01/T02 public inputs for non-public rows.`,
        });
        validatorArtifactPath = taskOutputPath(validatorRewrite, validatorPath);
        validatorText = await readTextPath(validatorArtifactPath, workflowCwd);
        validatorQuality = validatorArtifactQuality(validatorText);
      }

      artifacts.push(
        await sealArtifact(artifact(round, "developer", "developer-handoff", "Developer implementation handoff; hidden tests not disclosed.", ["orchestrator"], developerArtifactPath, "low", [intakeArtifactPath]), workflowCwd),
        await sealArtifact(artifact(round, "validator", "validator-plan", "Validator hidden stress plan created independently.", ["orchestrator"], validatorArtifactPath, "medium", [intakeArtifactPath]), workflowCwd),
      );

      const gatePath = `rct-eval/round-${round}/orchestrator-gate.md`;
      const gate = await ctx.task(`orchestrator-gate-${round}`, {
        context: "fresh",
        output: gatePath,
        outputMode: "file-only",
        cwd: workflowCwd,
        previous: { name: "round-artifacts", text: JSON.stringify({ developerArtifactPath, developerText, validatorArtifactPath, validatorText, validatorQuality, artifacts }, null, 2) },
        prompt: `Role: Orchestrator gate.\n\nEvaluate round ${round} using only artifacts. Do not leak Validator hidden rationale to Developer.\n\nInputs:\n- Intake: ${intakeArtifactPath}\n- Developer artifact: ${developerArtifactPath}\n- Validator artifact: ${validatorArtifactPath}\n\nDecide gates:\n1. SPEC_CLARITY\n2. VALIDATOR_INDEPENDENCE\n3. TEST_QUALITY\n4. IMPLEMENTATION_PUBLIC_CHECKS\n5. HIDDEN_VALIDATION\n6. CONTAMINATION\n7. PROGRESS\n\nStatic artifact quality facts are provided in the round-artifacts context. validatorQuality.ok means static checks found matrix, public rows, executable content, and non-public hidden/edge/stress coverage. If validatorQuality.ok is true, do not fail TEST_QUALITY or HIDDEN_VALIDATION for missing matrix/commands/hidden coverage; evaluate the concrete validatorText instead. If validatorQuality.ok is false, include validatorQuality.missing in failure_summary/debugger_context.\n\nContamination evidence must be based on manifest dependencies, allowed inputs, artifact hashes, or recorded stage/tool events. Treat role prose that lists other-role or global workflow-generated artifacts under changed/created as a report-format violation unless corroborated by actual dependency/tool-event evidence. Other-role/global artifacts include Developer artifacts in Validator prose, Validator artifacts in Developer prose, Orchestrator gate artifacts, and artifact-manifest.json. A role may list its own workflow output path under its own changed/created section (for example, Developer handoff in Developer prose or Validator plan in Validator prose); that role-owned self-report is not a TEST_QUALITY/PROGRESS failure by itself. Record only forbidden cross-role/global listings as TEST_QUALITY/PROGRESS issues, not VALIDATOR_INDEPENDENCE contamination.\n\nReturn strict JSON in a markdown code block with exactly these keys: verdict(pass|fail|inconclusive|contaminated), passed_gates[], failed_gates[], contamination_events[], failure_summary, debugger_context. debugger_context must be a string containing only failing tests/logs/repo facts, not Developer rationale or Validator hidden rationale. If structured context is helpful, serialize it into the string; do not emit an object for debugger_context.`,
      });
      const gateArtifactPath = taskOutputPath(gate, gatePath);

      artifacts.push(
        await sealArtifact(artifact(round, "orchestrator", "orchestrator-verdict", "Gate verdict and debugger-safe failure context.", ["debugger"], gateArtifactPath, "medium", [developerArtifactPath, validatorArtifactPath]), workflowCwd),
      );

      const gateDecision = parseGateDecision((await readTextPath(gateArtifactPath, workflowCwd)) || gate.text || "");
      passedGates.push(...gateDecision.passed_gates.map((gateName) => `round-${round}: ${gateName}`));
      failedGates.push(...gateDecision.failed_gates.map((gateName) => `round-${round}: ${gateName}`));
      contaminationEvents.push(...gateDecision.contamination_events.map((event) => `round-${round}: ${event}`));

      if (gateDecision.verdict === "contaminated") {
        verdict = "contaminated";
        break;
      }

      if (gateDecision.verdict === "pass") {
        verdict = "pass";
        break;
      }

      if (round === maxRounds) {
        verdict = gateDecision.verdict === "fail" ? "fail" : "inconclusive";
        failedGates.push(`round-${round}: max rounds reached`);
        previousPublicSummary = `Round ${round} failed and budget exhausted. See ${gateArtifactPath}.`;
        break;
      }

      const debuggerPath = `rct-eval/round-${round}/debugger-handoff.md`;
      const debuggerRun = await ctx.task(`debugger-round-${round}`, {
        context: "fresh",
        output: debuggerPath,
        outputMode: "file-only",
        cwd: workflowCwd,
        prompt: `Role: Debugger.\n\nYou may see: failing tests, execution logs, repo state, and minimal repair constraints from the Orchestrator gate.\nYou must not rely on Developer rationale or Validator hidden rationale.\nDo not weaken tests. Do not edit tests unless the gate explicitly says tests are invalid.\n\nGate artifact: ${gateArtifactPath}\nStructured failure summary: ${gateDecision.failure_summary}\nDebugger-safe context: ${gateDecision.debugger_context}\nTarget: ${target}\n\nTask:\nRepair the system minimally. Return changed files, exact failing evidence addressed, validation commands and exit codes, remaining risks, and whether any failure class repeated.`,
      });
      const debuggerArtifactPath = taskOutputPath(debuggerRun, debuggerPath);

      artifacts.push(
        await sealArtifact(artifact(round, "debugger", "debugger-handoff", "Debugger repair handoff from debugger-safe context only.", ["orchestrator"], debuggerArtifactPath, "low", [gateArtifactPath]), workflowCwd),
      );

      previousPublicSummary = `Round ${round} failed validation; Debugger attempted repair. Public-safe artifacts: gate=${gateArtifactPath}, debugger=${debuggerArtifactPath}.`;
    }

    const artifactManifestPath = "rct-eval/artifact-manifest.json";
    const sealedArtifacts = await Promise.all(artifacts.map((item) => sealArtifact(item, workflowCwd)));
    const artifactManifestSha256 = await writeArtifactManifest(artifactManifestPath, sealedArtifacts, workflowCwd);

    return {
      verdict,
      rounds_completed: sealedArtifacts.reduce((max, item) => Math.max(max, item.round), 0),
      passed_gates: passedGates,
      failed_gates: failedGates,
      contamination_events: contaminationEvents,
      artifacts: sealedArtifacts,
      artifact_manifest_path: artifactManifestPath,
      artifact_manifest_sha256: artifactManifestSha256,
      remaining_risks: verdict === "pass" ? [] : ["Workflow did not reach a passing structured gate verdict."],
      next_action:
        verdict === "pass"
          ? "ship"
          : verdict === "contaminated"
            ? "manual_review"
            : "rerun_with_clearer_spec",
    };
  })
  .compile();
