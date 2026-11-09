import "server-only";
import type { IntegrationType } from "@/lib/domain/enums";
import { genericAdapter } from "./generic";
import { logsAdapter } from "./logs";
import { sentryAdapter } from "./sentry";
import { snsAdapter } from "./sns";
import type { Adapter } from "./types";

export const ADAPTERS: Record<IntegrationType, Adapter> = {
  sentry: sentryAdapter,
  cloudwatch_sns: snsAdapter,
  cloudwatch_logs: logsAdapter,
  generic_webhook: genericAdapter,
};
