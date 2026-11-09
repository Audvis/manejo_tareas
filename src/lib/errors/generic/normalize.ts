import { computeFingerprint, sha256Hex } from "../fingerprint";
import { maskHeaders, maskQuery, maskUrl } from "../mask";
import {
  buildNormalizedError,
  type Frame,
  type NormalizeResult,
} from "../normalized";
import { parseStack } from "../stack-parse";
import type { GenericBody } from "./schemas";

// design §8.10 (GEN-1, GEN-3): generic body → one occurrence. Without a
// client fingerprint the computed one (§8.6) groups repeats.

export function genericFingerprint(body: GenericBody, frames: Frame[]): string {
  if (body.fingerprint) return `gen:${sha256Hex(body.fingerprint)}`;
  return computeFingerprint({
    source: "gen",
    scope: body.service ?? "",
    errorType: body.errorType,
    message: body.message,
    frames,
  });
}

function framesOf(body: GenericBody): Frame[] {
  if (body.frames && body.frames.length > 0) return body.frames;
  if (body.stacktrace) return parseStack(body.stacktrace)?.frames ?? [];
  return [];
}

export function normalizeGeneric(
  body: GenericBody,
  receivedAt: Date,
): NormalizeResult {
  const frames = framesOf(body);
  const parsedStack = body.stacktrace ? parseStack(body.stacktrace) : null;
  const occurredAt =
    body.timestamp === undefined ? receivedAt : new Date(body.timestamp);
  return {
    kind: "occurrences",
    events: [
      buildNormalizedError({
        source: "webhook",
        fingerprint: genericFingerprint(body, frames),
        sourceEventId: body.eventId,
        title: body.title,
        message: body.message,
        errorType: body.errorType ?? parsedStack?.errorType,
        level: body.level,
        environment: body.environment,
        release: body.release,
        service: body.service,
        occurredAt,
        stackFrames: frames,
        stackRaw: body.stacktrace,
        tags: body.tags ?? {},
        contexts: {},
        request: body.request
          ? {
              method: body.request.method ?? null,
              url: body.request.url ? maskUrl(body.request.url) : null,
              query: maskQuery(body.request.query),
              headers: maskHeaders(body.request.headers),
              data: body.request.data,
            }
          : undefined,
        user: body.user
          ? {
              id: body.user.id ?? null,
              email: body.user.email ?? null,
              username: body.user.username ?? null,
              ip_address: body.user.ipAddress ?? null,
            }
          : undefined,
        extra: body.extra ?? {},
        sourceUrl: body.url,
      }),
    ],
  };
}
