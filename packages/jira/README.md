# @abstraction-library/jira

The parts of Jira's REST API the app uses, as the Effect service `Jira`.

## Usage

```ts
import { Jira } from "@abstraction-library/jira";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

const Live = Jira.layer({
  host: "https://acme.atlassian.net",
  email,
  apiToken: Redacted.make(apiToken),
}).pipe(Layer.provide(FetchHttpClient.layer));

const program = Effect.gen(function* () {
  const jira = yield* Jira;
  yield* jira.transitionIssue("APP-1", "In Progress");
}).pipe(Effect.provide(Live));
```

## Errors

- `IssueNotFound`: the issue doesn't exist.
- `TransitionNotFound`: the issue's workflow has no transition into the requested status from where it is now. Carries the statuses it could move to.
- `JiraError`: anything unexpected (network failure, timeout, unhandled status, or a body that doesn't decode).

Requests are retried twice on transient failures and time out after 30 seconds.

## Testing

App code depends on `Jira`, so a test swaps the layer. `Layer.mock` takes only the methods the test needs; calling one left out fails the test:

```ts
import { Issue, Jira, TransitionNotFound } from "@abstraction-library/jira";

const JiraTest = Layer.mock(Jira, {
  getIssue: (key) =>
    Effect.succeed(
      new Issue({ key, fields: { summary: "Fix login", labels: [], status: { name: "To Do" } } }),
    ),
  transitionIssue: () => Effect.void,
});

const CannotTransition = Layer.mock(Jira, {
  transitionIssue: (key, toStatus) =>
    Effect.fail(new TransitionNotFound({ key, toStatus, available: ["Done"] })),
});
```

### This package's tests

[`jira.integration.test.ts`](./src/jira.integration.test.ts) runs the real layer against Jira's API mocked with [MSW](https://mswjs.io).
