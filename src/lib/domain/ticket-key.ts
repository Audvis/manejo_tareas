// design §12 ticketKey route param: `<PROJECT>-<number>`.
export const TICKET_KEY_REGEX = /^[A-Z][A-Z0-9]{1,9}-\d{1,9}$/;

export type TicketKeyParts = { projectKey: string; number: number };

/** Uppercases and validates a ticket key; null when invalid (→ notFound). */
export function parseTicketKey(value: string): string | null {
  const key = decodeURIComponent(value).trim().toUpperCase();
  return TICKET_KEY_REGEX.test(key) ? key : null;
}

export function splitTicketKey(key: string): TicketKeyParts | null {
  const parsed = parseTicketKey(key);
  if (!parsed) return null;
  const dash = parsed.lastIndexOf("-");
  return {
    projectKey: parsed.slice(0, dash),
    number: Number(parsed.slice(dash + 1)),
  };
}
