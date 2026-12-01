# @abstraction-library/gitlab

The parts of GitLab's REST API the app uses, as the Effect service `GitLab`.

## Usage

```ts
import { GitLab } from "@abstraction-library/gitlab";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

const Live = GitLab.layer({ token: Redacted.make(token), host: "https://gitlab.example.com" }).pipe(
  Layer.provide(FetchHttpClient.layer),
);

const program = Effect.gen(function* () {
  const gitlab = yield* GitLab;
  return yield* gitlab.getProject("acme/app");
}).pipe(Effect.provide(Live));
```

`host` defaults to gitlab.com.

## Errors

- `ProjectNotFound`: `getProject` got a 404.
- `MergeRequestAlreadyExists`: `createMergeRequest` found an open merge request for the source branch.
- `GitLabError`: anything unexpected (network failure, timeout, unhandled status, or a body that doesn't decode).

Requests are retried twice on transient failures and time out after 30 seconds.

## Testing

App code depends on `GitLab`, so a test swaps the layer. `Layer.mock` takes only the methods the test needs; calling one left out fails the test:

```ts
import {
  GitLab,
  MergeRequest,
  MergeRequestAlreadyExists,
  Project,
} from "@abstraction-library/gitlab";

const GitLabTest = Layer.mock(GitLab, {
  getProject: () => Effect.succeed(new Project({ default_branch: "main" })),
  createMergeRequest: () =>
    Effect.succeed(
      new MergeRequest({ iid: 1, web_url: "https://gitlab.com/acme/app/-/merge_requests/1" }),
    ),
});

const MergeRequestExists = Layer.mock(GitLab, {
  createMergeRequest: (project, { sourceBranch }) =>
    Effect.fail(new MergeRequestAlreadyExists({ project, sourceBranch })),
});
```

### This package's tests

[`gitlab.integration.test.ts`](./src/gitlab.integration.test.ts) runs the real layer against GitLab's API mocked with [MSW](https://mswjs.io).
