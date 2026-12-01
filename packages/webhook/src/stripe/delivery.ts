import { Context, type DateTime } from "effect";

export class StripeDelivery extends Context.Service<
  StripeDelivery,
  {
    readonly timestamp: DateTime.Utc;
  }
>()("@kit/webhook/StripeDelivery") {}
