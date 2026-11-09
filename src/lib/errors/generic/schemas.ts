import { z } from "zod";
import { ERROR_LEVELS } from "@/lib/domain/enums";
import { FrameSchema } from "../normalized";

// design §8.10: the documented generic webhook contract. Strict at the top
// level (an unknown key is usually a sender typo); `extra` carries anything
// else.

const https = z
  .string()
  .max(2048)
  .refine((u) => {
    try {
      return new URL(u).protocol === "https:";
    } catch {
      return false;
    }
  }, "must be an https URL");

export const GenericBodySchema = z
  .object({
    eventId: z.string().min(1).max(200),
    title: z.string().min(1).max(255).optional(),
    message: z.string().min(1).max(10_000),
    level: z.enum(ERROR_LEVELS).default("error"),
    environment: z.string().max(64).optional(),
    release: z.string().max(200).optional(),
    service: z.string().max(200).optional(),
    timestamp: z
      .union([z.iso.datetime({ offset: true }), z.number().int().nonnegative()])
      .optional(),
    errorType: z.string().max(200).optional(),
    stacktrace: z.string().max(50_000).optional(),
    frames: z.array(FrameSchema).max(200).optional(),
    tags: z
      .record(z.string(), z.string())
      .refine((t) => Object.keys(t).length <= 100, "at most 100 tags")
      .optional(),
    request: z
      .object({
        method: z.string().optional(),
        url: z.string().optional(),
        headers: z.record(z.string(), z.string()).optional(),
        query: z.unknown().optional(),
        data: z.unknown().optional(),
      })
      .optional(),
    user: z
      .object({
        id: z.string().optional(),
        email: z.string().optional(),
        username: z.string().optional(),
        ipAddress: z.string().optional(),
      })
      .optional(),
    fingerprint: z.string().min(1).max(200).optional(),
    url: https.optional(),
    extra: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type GenericBody = z.infer<typeof GenericBodySchema>;

/** First three zod issues as `path: message` (§8.1 step 8). */
export function summarizeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
}
