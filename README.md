# abstraction-library

Small, tested abstractions built on [Effect](https://effect.website) v4.

| Package | What it is |
| --- | --- |
| [`@abstraction-library/github`](./packages/github) | GitHub REST client: repos and pull requests |
| [`@abstraction-library/gitlab`](./packages/gitlab) | GitLab REST client: projects and merge requests, self-hosted or gitlab.com |
| [`@abstraction-library/jira`](./packages/jira) | Jira REST client: issues, JQL search and status transitions |

## Scripts

```bash
pnpm install
pnpm test        # vitest, all packages
pnpm typecheck   # tsc per package
pnpm lint        # biome
```
