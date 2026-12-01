# @abstraction-library/github

The parts of GitHub's REST API the app uses, as the Effect service `GitHub`.

## Usage

```ts
import { GitHub } from "@abstraction-library/github";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

const Live = GitHub.layer({ token: Redacted.make(token) }).pipe(
  Layer.provide(FetchHttpClient.layer),
);

const program = Effect.gen(function* () {
  const github = yield* GitHub;
  return yield* github.getRepo("acme/app");
}).pipe(Effect.provide(Live));
```

## Errors

- `RepoNotFound`: `getRepo` got a 404.
- `GitHubError`: anything unexpected (network failure, timeout, unhandled status, or a body that doesn't decode).

Requests are retried twice on transient failures and time out after 30 seconds.

## Testing

App code depends on `GitHub`, so a test swaps the layer. `Layer.mock` takes only the methods the test needs; calling one left out fails the test:

```ts
import { GitHub, PullRequest, Repo, RepoNotFound } from "@abstraction-library/github";

const GitHubTest = Layer.mock(GitHub, {
  getRepo: () => Effect.succeed(new Repo({ default_branch: "main" })),
  createPullRequest: () =>
    Effect.succeed(new PullRequest({ number: 1, html_url: "https://github.com/acme/app/pull/1" })),
});

const RepoMissing = Layer.mock(GitHub, {
  getRepo: (repo) => Effect.fail(new RepoNotFound({ repo })),
});
```

### This package's tests

[`github.integration.test.ts`](./src/github.integration.test.ts) runs the real layer against GitHub's API mocked with [MSW](https://mswjs.io).
