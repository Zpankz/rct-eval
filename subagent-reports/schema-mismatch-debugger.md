# Schema mismatch: `debugger_context` object causes gate parse failure

## Root cause

`round-1/orchestrator-gate.md` is valid fenced JSON, but `debugger_context` is a JSON object. `src/gate-utils.ts:45-49` only accepts `debugger_context` when `typeof debugger_context === "string"`, so `parseGateDecision()` rejects the whole gate and returns fail-closed `STRUCTURED_GATE_PARSE`. Then `rct-eval.ts:179-206` propagates that inconclusive parse result into final workflow state instead of using the gate's real `fail` verdict and debugger-safe context.

Evidence: parsing the completed gate artifact currently returns:

```json
{"verdict":"inconclusive","failed_gates":["STRUCTURED_GATE_PARSE"]}
```

while the artifact itself contains a real `"verdict":"fail"` and structured `debugger_context` object.

## Minimal TDD fix

1. Add one failing behavior test in `tests/rct-eval.test.ts` near the existing `parseGateDecision` cases:
   - Input: valid gate JSON with `debugger_context: { repo_facts: ["..."] }`.
   - Expected: decision keeps original verdict, does **not** include `STRUCTURED_GATE_PARSE`, and exposes `debugger_context` as a string containing the structured facts, e.g. pretty `JSON.stringify(object, null, 2)`.

2. Implement minimal parser change in `src/gate-utils.ts`:
   - Keep `GateDecision.debugger_context: string` because `rct-eval.ts:206` interpolates it into the Debugger prompt.
   - Replace the strict `typeof debugger_context !== "string"` rejection with a small coercion helper:
     - string -> unchanged
     - non-null object/array -> `JSON.stringify(value, null, 2)`
     - missing/null/number/boolean -> reject and fail closed
   - Keep all existing array/verdict/pass/contamination validation unchanged.

3. Optional prompt hardening in `rct-eval.ts:171`:
   - Clarify `debugger_context` may be a string or JSON object containing only failing tests/logs/repo facts, or require a string if you prefer strict schema. Parser-side tolerance is still recommended because gate output already naturally used an object.

## Validation

Run:

```bash
npm test
npm run typecheck
```

Also reparse `round-1/orchestrator-gate.md`; expected result is `verdict: "fail"`, failed gates from the artifact, and debugger context stringified from the object.

## Risks

- Broader acceptance could pass through hidden rationale if the gate places it inside the object; this is not worse than current string acceptance. Keep `contamination_events` validation and gate prompt restrictions.
- Do not stringify arbitrary scalars; accepting `42` or `true` would weaken schema quality.
- Pretty JSON changes debugger prompt formatting only; downstream type remains string.
