import { z } from "zod";

// design §8.7, §12: Sentry controls these shapes, so the envelopes are
// lenient (passthrough, nested fields optional) and the normalizer is
// defensive. Only the fields the app reads are named.

const id = z.union([z.string(), z.number()]).transform(String);

export const SentryEventSchema = z
  .object({
    event_id: z.string().optional(),
    issue_id: id.optional(),
    web_url: z.string().optional(),
  })
  .passthrough();

export const SentryIssueSchema = z
  .object({
    id,
    title: z.string().optional(),
    level: z.string().optional(),
    web_url: z.string().nullable().optional(),
    permalink: z.string().nullable().optional(),
    lastSeen: z.string().optional(),
    firstSeen: z.string().optional(),
    metadata: z
      .object({ type: z.string().optional(), value: z.string().optional() })
      .passthrough()
      .optional(),
    lastEvent: z.object({ id: z.string().optional() }).passthrough().optional(),
  })
  .passthrough();

export const SentryEnvelopeSchema = z
  .object({
    action: z.string().optional(),
    data: z
      .object({
        event: SentryEventSchema.optional(),
        error: SentryEventSchema.optional(),
        issue: SentryIssueSchema.optional(),
      })
      .passthrough()
      .optional(),
    actor: z
      .object({
        type: z.string().optional(),
        id: id.optional(),
        name: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type SentryEnvelope = z.infer<typeof SentryEnvelopeSchema>;
