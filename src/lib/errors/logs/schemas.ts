import { z } from "zod";

// design §8.9: the forwarder → app wire format. Message size is measured in
// UTF-8 bytes on both sides.

export const MAX_LOG_EVENTS = 500;
export const MAX_LOG_MESSAGE_BYTES = 65_536;
export const MAX_GROUPED_IDS = 1000;

export const LogEventSchema = z.object({
  id: z.string().min(1),
  timestamp: z.number().int().nonnegative(),
  message: z
    .string()
    .refine((m) => Buffer.byteLength(m, "utf8") <= MAX_LOG_MESSAGE_BYTES, {
      message: `message exceeds ${MAX_LOG_MESSAGE_BYTES} UTF-8 bytes`,
    }),
  groupedIds: z.array(z.string()).max(MAX_GROUPED_IDS),
});
export type LogEvent = z.infer<typeof LogEventSchema>;

export const LogsBatchSchema = z.object({
  version: z.literal(1),
  batchId: z.string().min(1).max(200),
  owner: z.string(),
  region: z.string().min(1),
  logGroup: z.string().min(1),
  logStream: z.string(),
  subscriptionFilters: z.array(z.string()),
  events: z.array(LogEventSchema).min(1).max(MAX_LOG_EVENTS),
});
export type LogsBatch = z.infer<typeof LogsBatchSchema>;
