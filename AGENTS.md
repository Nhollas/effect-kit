## Guidelines

- This is pre-launch software with no users: prefer the breaking change to migrations, shims or backwards-compatible paths.
- No inline comments. If code needs explaining, rename it, restructure it, or link the spec or ADR that explains it. Delete inline comments in code you touch.
- Trunk-based development: commit and push straight to `main`. No feature branches or merge requests.

## Learning more about Effect

This repository uses the Effect TypeScript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md` **completely**, and follow the links in the file when required.

If you need to learn more about particular Effect APIs and concepts that the guide doesn't cover, search through the source code in `node_modules/effect/src`.
