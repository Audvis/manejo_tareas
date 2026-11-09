import { createHash, randomBytes, randomInt } from "node:crypto";

// design §4.5 / SEC-5: API tokens are `mt_<prefix>_<secret>`. The prefix is
// 8 base62 characters shown in the UI; the secret is 32 CSPRNG bytes as
// base64url (43 characters, 256 bits). Only sha256(fullToken) is stored.

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const PREFIX_LENGTH = 8;
const SECRET_BYTES = 32;

export const API_TOKEN_REGEX = /^mt_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{43}$/;

export type GeneratedApiToken = {
  /** The full token, shown to the user once and never stored. */
  token: string;
  prefix: string;
  hash: Buffer;
};

function base62(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += BASE62[randomInt(BASE62.length)];
  return out;
}

export function hashApiToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

/** The visible part of a token, or null when the format is wrong. */
export function tokenPrefix(token: string): string | null {
  return API_TOKEN_REGEX.test(token) ? token.slice(3, 3 + PREFIX_LENGTH) : null;
}

export function generateApiToken(): GeneratedApiToken {
  const prefix = base62(PREFIX_LENGTH);
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  const token = `mt_${prefix}_${secret}`;
  return { token, prefix, hash: hashApiToken(token) };
}

/** PostgREST text form of a bytea value (`\x<hex>`). */
export function byteaHex(value: Buffer): string {
  return `\\x${value.toString("hex")}`;
}
