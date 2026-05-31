## Findings

1. Structured gate parsing reads gate.text even though gate output is configured file-only. The orchestrator gate task writes to gatePath with outputMode file-only (rct-eval.ts:229-235), then parses parseGateDecision(gate.text || "") (rct-eval.ts:243). Empty text falls through to STRUCTURED_GATE_PARSE inconclusive (rct-eval.ts:124-131), while the file path is gateArtifactPath from taskOutputPath (rct-eval.ts:237).

2. Artifact manifest entry is not hashed in the manifest. Prior artifacts are sealed through sealArtifact before insertion (rct-eval.ts:195-197, rct-eval.ts:224-227, rct-eval.ts:239-241, rct-eval.ts:279-281), but the manifest artifact is appended with raw artifact(...) (rct-eval.ts:287-298) and then written (rct-eval.ts:300) without calling sealArtifact, so artifact-manifest lacks sha256.

3. Validation scripts require local tools that package does not declare. npm test, typecheck, and workflow:smoke invoke npx --no-install tsx and tsc (package.json:24-28), but devDependencies is empty (package.json:30). Fresh package install has no declared source for tsx or typescript.
