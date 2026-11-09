import { z } from "zod";

// design §8.8: the SNS envelope, a discriminated union on Type. Every field
// used by the canonical string is required, so it can never contain
// "undefined". Any other Type or a missing field → 401, nothing stored.

const s = z.string().min(1);

const common = {
  MessageId: s,
  TopicArn: s,
  Message: z.string(),
  Timestamp: s,
  SignatureVersion: s,
  Signature: s,
  SigningCertURL: s,
};

export const SnsNotificationSchema = z
  .object({
    Type: z.literal("Notification"),
    ...common,
    Subject: z.string().optional(),
    UnsubscribeURL: z.string().optional(),
  })
  .passthrough();

const confirmation = { ...common, SubscribeURL: s, Token: s };

export const SnsSubscriptionConfirmationSchema = z
  .object({ Type: z.literal("SubscriptionConfirmation"), ...confirmation })
  .passthrough();

export const SnsUnsubscribeConfirmationSchema = z
  .object({ Type: z.literal("UnsubscribeConfirmation"), ...confirmation })
  .passthrough();

export const SnsEnvelopeSchema = z.discriminatedUnion("Type", [
  SnsNotificationSchema,
  SnsSubscriptionConfirmationSchema,
  SnsUnsubscribeConfirmationSchema,
]);
export type SnsEnvelope = z.infer<typeof SnsEnvelopeSchema>;

/** CloudWatch alarm state-change message (inside Notification.Message). */
export const AlarmMessageSchema = z
  .object({
    AlarmName: z.string().min(1),
    NewStateValue: z.string().min(1),
    AlarmDescription: z.string().nullable().optional(),
    AWSAccountId: z.string().optional(),
    NewStateReason: z.string().optional(),
    StateChangeTime: z.string().optional(),
    Region: z.string().optional(),
    AlarmArn: z.string().optional(),
    OldStateValue: z.string().optional(),
    Trigger: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
export type AlarmMessage = z.infer<typeof AlarmMessageSchema>;
