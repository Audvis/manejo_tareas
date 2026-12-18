/**
 * A stable accent per project, derived from its key, so the same project has
 * the same colour in the sidebar, the projects page and its header.
 */
// Corporate range: blues, teals and slate-indigo only.
const HUES = [255, 235, 215, 195, 270, 245, 225, 205] as const;

export function projectHue(key: string): number {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return HUES[hash % HUES.length]!;
}

/** Sets the hue the `project-chip` / `project-tint` utilities read. */
export function projectChipStyle(key: string): React.CSSProperties {
  return { ["--project-hue" as string]: String(projectHue(key)) };
}
