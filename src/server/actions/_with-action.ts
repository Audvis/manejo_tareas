import "server-only";
import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResult } from "@/lib/domain/result";
import { parseForUi } from "@/lib/domain/zod-i18n";
import { AppError, isUnexpected } from "@/server/db/errors";
import { log } from "@/server/log";

// design §11: every server action parses its input with parseForUi, never
// throws expected failures to the client, and logs unexpected ones with a
// request id.

export function fail<T = never>(error: AppError): ActionResult<T> {
  return {
    ok: false,
    error: {
      code: error.code,
      messageKey: error.messageKey,
      ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
    },
  };
}

export function withAction<S extends z.ZodType, T>(
  name: string,
  schema: S,
  handler: (input: z.output<S>) => Promise<T>,
): (input: z.input<S>) => Promise<ActionResult<T>> {
  return async (raw) => {
    const parsed = parseForUi(schema, raw);
    if (!parsed.success) {
      return fail(
        new AppError("validation_failed", { fieldErrors: parsed.fieldErrors }),
      );
    }
    const started = Date.now();
    try {
      const data = await handler(parsed.data);
      return { ok: true, data };
    } catch (err) {
      // Let redirect() and notFound() propagate to Next.js.
      unstable_rethrow(err);
      const requestId = randomUUID();
      if (err instanceof AppError) {
        const level = isUnexpected(err) ? "error" : "info";
        log[level](`action.${name}`, {
          requestId,
          outcome: err.code,
          durationMs: Date.now() - started,
          ...(level === "error" ? { cause: err.cause } : {}),
        });
        return fail(err);
      }
      log.error(`action.${name}`, {
        requestId,
        outcome: "internal_error",
        durationMs: Date.now() - started,
        error: err,
      });
      return fail(new AppError("internal_error"));
    }
  };
}
