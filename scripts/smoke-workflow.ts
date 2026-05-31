import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

try {
  require.resolve("@bastani/workflows");
} catch {
  console.warn(
    "SKIP workflow smoke: @bastani/workflows is provided by the Atomic host and is not resolvable in this standalone checkout.",
  );
  process.exit(0);
}

const { default: workflow } = await import("../.atomic/workflows/rct-eval.ts");
const definition = workflow as { name?: string; description?: string; inputs?: unknown };

if (definition.name !== "rct-eval") {
  throw new Error(`Expected workflow name rct-eval, got ${String(definition.name)}`);
}

console.log(
  JSON.stringify({
    loaded: true,
    name: definition.name,
    description: definition.description,
  }),
);
