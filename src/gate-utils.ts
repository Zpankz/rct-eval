import { createHash } from "node:crypto";

export type Verdict = "pass" | "fail" | "inconclusive" | "contaminated";

export type GateDecision = {
  verdict: Verdict;
  passed_gates: string[];
  failed_gates: string[];
  contamination_events: string[];
  failure_summary: string;
  debugger_context: string;
};

const VERDICTS = new Set<Verdict>(["pass", "fail", "inconclusive", "contaminated"]);

export function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export type ArtifactQuality = { ok: boolean; missing: string[] };

export function validatorArtifactQuality(text: string): ArtifactQuality {
  const missing: string[] = [];
  const hasMatrix = text
    .split(/\r?\n/)
    .some((line) => /\b(?:id|case)\b/i.test(line) && /\binput\b/i.test(line) && /\bexpected(?:\s+output)?\b/i.test(line));
  const hasPositiveAddition = /(?:1\s*\+\s*2|1\s+2)[\s\S]{0,120}\b3\b/i.test(text);
  const hasMixedSignAddition = /(?:-1\s*\+\s*1|-1\s+1)[\s\S]{0,120}\b0\b/i.test(text);
  const hasExecutableContent = /```(?:bash|sh|ts|js|python)?[\s\S]*(?:npm|node|tsx|python|bash|printf|echo)[\s\S]*```|`[^`]*(?:npm|node|tsx|python|bash|printf|echo)[^`]*`/i.test(text);
  const hasSelfReferenceOnlyClaim = /Key executable commands are embedded in:\s*\n- `rct-eval\/round-1\/validator-plan\.md`/i.test(text);
  const nonPublicCaseIds = Array.from(
    new Set(
      text
        .split(/\r?\n/)
        .filter((line) => /\b(?:T0[3-9]|T[1-9][0-9]+|H\d+|E\d+|S\d+)\b/i.test(line))
        .filter((line) => /\b(?:hidden|edge|stress|adversarial|regression|misuse|boundary|zero|large|overflow)\b/i.test(line))
        .filter((line) => !/(?:1\s*\+\s*2|1\s+2)[\s\S]{0,80}\b3\b/i.test(line) && !/(?:-1\s*\+\s*1|-1\s+1)[\s\S]{0,80}\b0\b/i.test(line))
        .flatMap((line) => line.match(/\b(?:T0[3-9]|T[1-9][0-9]+|H\d+|E\d+|S\d+)\b/gi) ?? []),
    ),
  );
  const hasNonPublicCoverage = nonPublicCaseIds.length > 0;
  const hasNonPublicExecutableCoverage = nonPublicCaseIds.some((id) => {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:--case\\s+${escaped}|[\"'\\(]${escaped}[\"'\\)]|VALID_CASES[\\s\\S]{0,800}${escaped}|CASES[\\s\\S]{0,800}${escaped})`, "i").test(text);
  });

  if (!hasMatrix) missing.push("concrete test matrix");
  if (!hasPositiveAddition) missing.push("positive addition row");
  if (!hasMixedSignAddition) missing.push("mixed-sign addition row");
  if (!hasExecutableContent) missing.push("executable commands or test file");
  if (!hasNonPublicCoverage) missing.push("non-public hidden/edge/stress row");
  if (!hasNonPublicExecutableCoverage) missing.push("non-public hidden/edge/stress executable coverage");
  if (hasSelfReferenceOnlyClaim) missing.push("no self-reference-only command claim");

  return { ok: missing.length === 0, missing };
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((item) => typeof item === "string") ? value : undefined;
}

function debuggerContextText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value !== null && typeof value === "object") return JSON.stringify(value, null, 2);
  return undefined;
}

function failClosedGateDecision(): GateDecision {
  return {
    verdict: "inconclusive",
    passed_gates: [],
    failed_gates: ["STRUCTURED_GATE_PARSE"],
    contamination_events: [],
    failure_summary: "Orchestrator gate did not emit valid structured JSON; refusing to infer pass/fail from prose.",
    debugger_context: "Gate output was not machine-parseable. Re-run gate with strict JSON output before debugging implementation.",
  };
}

function parseGateObject(value: unknown): GateDecision | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  const verdict = candidate.verdict;
  if (typeof verdict !== "string" || !VERDICTS.has(verdict as Verdict)) return undefined;

  const passed_gates = stringArray(candidate.passed_gates);
  const failed_gates = stringArray(candidate.failed_gates);
  const contamination_events = stringArray(candidate.contamination_events);
  const failure_summary = candidate.failure_summary;
  const debugger_context = debuggerContextText(candidate.debugger_context);

  if (!passed_gates || !failed_gates || !contamination_events) return undefined;
  if (typeof failure_summary !== "string" || debugger_context === undefined) return undefined;

  if (verdict === "pass" && (passed_gates.length === 0 || failed_gates.length > 0 || contamination_events.length > 0)) {
    return undefined;
  }
  if (verdict === "contaminated" && contamination_events.length === 0) {
    return undefined;
  }

  return {
    verdict: verdict as Verdict,
    passed_gates,
    failed_gates,
    contamination_events,
    failure_summary,
    debugger_context,
  };
}

function jsonSlice(text: string): string | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  return text.slice(start, end + 1);
}

export function parseGateDecision(text: string): GateDecision {
  const candidates: string[] = [];
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const match of text.matchAll(fenceRegex)) {
    candidates.push(match[1] || "");
  }
  candidates.push(text);

  for (const candidate of candidates) {
    const slice = jsonSlice(candidate.trim());
    if (!slice) continue;
    try {
      const parsed = parseGateObject(JSON.parse(slice));
      if (parsed) return parsed;
    } catch {
      // Try the next candidate; fail closed below if none parse.
    }
  }

  return failClosedGateDecision();
}
