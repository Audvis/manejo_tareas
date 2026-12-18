/**
 * A stable accent per project, derived from its key, so the same project has
 * the same colour in the sidebar, the projects page and its header.
 */
const HUES = [275, 300, 330, 20, 55, 150, 185, 225] as const;

export function projectHue(key: string): number {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return HUES[hash % HUES.length]!;
}

/** Sets the hue the `project-chip` / `project-tint` utilities read. */
export function projectChipStyle(key: string): React.CSSProperties {
  return { ["--project-hue" as string]: String(projectHue(key)) };
}
