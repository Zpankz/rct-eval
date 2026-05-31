## Review: Atomic workflow fit

### Findings
- `package.json:14-28` matches Atomic/Pi discovery and validation shape: both `atomic.workflows` and `pi.workflows` point at `./.atomic/workflows`, and scripts include `test`, `typecheck`, `workflow:smoke`, and `validate`.
- `.atomic/workflows/rct-eval.ts` is a symlink to `../../rct-eval.ts`, so there is no divergent workflow copy between canonical source and Atomic-discoverable path.
- `.atomic/extensions/workflow/config.json:2-6` registers the same workflow path (`./.atomic/workflows/rct-eval.ts`), consistent with local discovery.

### Blocker
- `package.json:24-30` uses `npx --no-install tsx` but `devDependencies` is empty. If `tsx` is not already available in the environment, `test`/`workflow:smoke`/`validate` will fail on a fresh checkout.
