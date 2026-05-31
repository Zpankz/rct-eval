## bd-2b3 packaging analysis: make `rct-eval` Atomic-discoverable

### Current state
- Workflow implementation exists and is valid Atomic workflow shape: `rct-eval.ts:1` imports `defineWorkflow`, `rct-eval.ts:44-45` exports default `defineWorkflow("rct-eval")`, `rct-eval.ts:46-75` declares inputs/worktree binding, and `rct-eval.ts:181-196` returns compiled workflow output.
- Project discovery path already exists: `.atomic/workflows/rct-eval.ts` exists and is byte-identical to root `rct-eval.ts`.
- Package manifest already exists: `package.json:2-6` names/describes package, `package.json:7-13` includes `atomic-package`/`pi-package` keywords, `package.json:14-18` declares `atomic.workflows: ["./.atomic/workflows"]`, and `package.json:19-23` mirrors legacy `pi.workflows`.
- TypeScript pathing is local to installed Atomic: `tsconfig.json:8-11` maps `@bastani/workflows` to `/Users/mikhail/node_modules/@bastani/atomic/dist/builtin/workflows/src/index.ts`; `tsconfig.json:13` currently typechecks only root `./rct-eval.ts`.

### Atomic discovery rules used
- Project workflows are discovered from `.atomic/workflows/*.{ts,js,mjs,cjs}`; docs: `/Users/mikhail/node_modules/@bastani/atomic/docs/workflows.md:369-381`.
- Installed packages are discovered through package metadata or conventional `workflows/` directories; docs: `/Users/mikhail/node_modules/@bastani/atomic/docs/workflows.md:378-381` and `:430-459`.
- Package metadata form is `keywords: ["atomic-package", "pi-package"]` plus `atomic.workflows`; docs: `/Users/mikhail/node_modules/@bastani/atomic/docs/workflows.md:430-449`.
- Reload/list commands are `/workflow reload`, `/workflow list`, `/workflow inputs <name>`; docs: `/Users/mikhail/node_modules/@bastani/atomic/docs/workflows.md:540-556`.

### Smallest safe packaging change
No code change needed for workflow logic.

Recommended packaging layout to commit:
1. Keep/add `package.json` exactly as package metadata entry point, with `atomic.workflows` pointing to `./.atomic/workflows`.
2. Keep/add `.atomic/workflows/rct-eval.ts` as the Atomic project-discovery file.
3. To avoid two divergent copies, prefer one canonical source:
   - safest if preserving existing root path: make `.atomic/workflows/rct-eval.ts` a symlink to `../../rct-eval.ts`; or
   - if symlinks are undesirable in package/gallery tooling: move canonical source to `.atomic/workflows/rct-eval.ts` and replace root `rct-eval.ts` with a symlink to `.atomic/workflows/rct-eval.ts`, or update `tsconfig.json:13` to include `.atomic/workflows/rct-eval.ts`.

Exact minimal file actions for bd-2b3 if starting from user-listed files only:
- Add `package.json`.
- Add directory `.atomic/workflows/`.
- Add `.atomic/workflows/rct-eval.ts` as symlink `../../rct-eval.ts` (preferred minimal/no-duplicate) or as copied file if symlinks are not accepted.

### Validation commands
Run from `/Users/mikhail/rct-eval`:
```bash
npm run typecheck
atomic install ./ -l
```
Then inside Atomic from the project:
```text
/workflow reload
/workflow list
/workflow inputs rct-eval
```
Expected validation signal: `rct-eval` appears in `/workflow list`, and `/workflow inputs rct-eval` shows `objective`, `target`, `max_rounds`, `base_branch`, and `git_worktree_dir` from `rct-eval.ts:46-75`.
