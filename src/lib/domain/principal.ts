// design §4.2: non-user principals store an English display name such as
// "Agent: deploy-bot" or "Sentry: Prod". The UI shows the translated kind
// label plus the bare name instead.

export function bareName(kind: string, displayName: string): string {
  if (kind === "user") return displayName;
  const sep = displayName.indexOf(": ");
  return sep >= 0 ? displayName.slice(sep + 2) : displayName;
}
