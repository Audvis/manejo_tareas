import "server-only";
import type { DeliveryErrorCode } from "@/lib/domain/codes";
import type { IntegrationType } from "@/lib/domain/enums";
import type { NormalizeResult } from "@/lib/errors/normalized";
import type { Database } from "@/lib/supabase/database.types";

// design §8.1: what each source plugs into the shared pipeline.

export type IngestIntegration =
  Database["public"]["Functions"]["get_integration_for_ingest"]["Returns"][number];

export type VerifyOutcome = { ok: true } | { ok: false; reason: string };

/** A delivery key, or why the body cannot produce one (fallback key, §8.1 step 8). */
export type DeliveryKeyResult = { key: string } | { schemaError: string };

export type NormalizeContext = {
  integration: IngestIntegration;
  /** The allow-listed request headers stored with the delivery. */
  headers: Record<string, string>;
  now: Date;
};

export type Adapter = {
  type: IntegrationType;
  maxBodyBytes: () => number;
  verify: (
    raw: Buffer,
    headers: Headers,
    integration: IngestIntegration,
  ) => Promise<VerifyOutcome>;
  deliveryKey: (
    parsed: unknown,
    headers: Headers,
    raw: Buffer,
  ) => DeliveryKeyResult | undefined;
  /** SNS (Un)SubscriptionConfirmation: confirmed even for archived projects. */
  isControlMessage: (parsed: unknown) => boolean;
  normalize: (parsed: unknown, ctx: NormalizeContext) => NormalizeResult;
};

/** A failure with a delivery error code (§4.7 `last_error`). */
export class IngestError extends Error {
  constructor(
    readonly code: DeliveryErrorCode,
    detail = "",
  ) {
    super(detail || code);
    this.name = "IngestError";
  }
}
