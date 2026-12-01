import { Context } from "effect";

export class GitHubDelivery extends Context.Service<
  GitHubDelivery,
  {
    readonly event: string;
    readonly deliveryId: string;
  }
>()("@kit/webhook/GitHubDelivery") {}
