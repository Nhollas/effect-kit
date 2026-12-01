# effect-kit

Small, tested building blocks for [Effect](https://effect.website) v4.

| Package | What it is |
| --- | --- |
| [`@kit/github`](./packages/github) | GitHub REST client: repos and pull requests |
| [`@kit/gitlab`](./packages/gitlab) | GitLab REST client: projects and merge requests, self-hosted or gitlab.com |
| [`@kit/jira`](./packages/jira) | Jira REST client: issues, JQL search and status transitions |
| [`@kit/queue`](./packages/queue) | Message queue the app owns, backed by SQS or memory, with a shared contract test |
| [`@kit/record-store`](./packages/record-store) | Records by key with conditional writes, for duplicates, claims and crash recovery; backed by DynamoDB or memory |
| [`@kit/webhook`](./packages/webhook) | Verifies GitHub and Stripe webhook signatures, as `HttpApi` middleware or a plain function |

## Scripts

```bash
pnpm install       # pnpm and Node come from devEngines; patches tsc and oxlint with Effect's rules
pnpm check         # everything below
pnpm format        # oxfmt
pnpm lint          # oxlint, type-aware, with Effect's recommended rules
pnpm knip          # unused files, exports and dependencies
pnpm typecheck     # tsc (TypeScript 7) per package
pnpm test          # vitest, all packages
```

Git hooks (husky): `commit-msg` runs commitlint (Conventional Commits), `pre-commit` runs knip and lint-staged, `pre-push` runs `pnpm check`.
