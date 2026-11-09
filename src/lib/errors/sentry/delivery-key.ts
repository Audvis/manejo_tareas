import { sha256Hex } from "../fingerprint";
import { SentryEnvelopeSchema } from "./schemas";

// design §8.7 delivery keys. Keying on event_id collapses the same event sent
// by several alert rules, and issue.created with an event id dedups against
// the matching event_alert.

export function sentryDeliveryKey(
  resource: string | null | undefined,
  body: unknown,
  rawBody: Buffer,
): string {
  const env = SentryEnvelopeSchema.safeParse(body);
  const data = env.success ? env.data.data : undefined;
  const action = env.success ? env.data.action : undefined;

  if (resource === "event_alert" || resource === "error") {
    const eventId = data?.event?.event_id ?? data?.error?.event_id;
    if (eventId) return `event:${eventId}`;
  }
  if (resource === "issue" && data?.issue) {
    const issue = data.issue;
    if (action === "created") {
      const eventId = issue.lastEvent?.id ?? data.event?.event_id;
      return eventId ? `event:${eventId}` : `issue:created:${issue.id}`;
    }
    if (action) {
      return `issue:${action}:${issue.id}:${sha256Hex(rawBody).slice(0, 16)}`;
    }
  }
  return `body:${sha256Hex(rawBody)}`;
}
