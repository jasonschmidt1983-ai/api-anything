// Sidebar structure and keyboard rules. Pure, so the rules are tested without a DOM.

export const NAV_GROUPS = [
  { id: "workspace", label: "Workspace", pages: ["Overview", "My Portfolio", "Opportunities", "Reports"] },
  { id: "clubs", label: "Clubs", pages: ["National Club Directory", "Club Discovery", "Contact Intelligence"] },
  { id: "data", label: "Data quality", pages: ["Data Verification", "Sources", "Workbook Import"] },
] as const;

export type NavGroupId = (typeof NAV_GROUPS)[number]["id"];

export const THEMES = [
  { id: "navy", label: "Navy and gold" },
  { id: "burgundy", label: "Burgundy" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export const groupOf = (page: string): NavGroupId | undefined => NAV_GROUPS.find((g) => (g.pages as readonly string[]).includes(page))?.id;

/** Index to focus after an arrow, Home or End key among `count` visible items; undefined for other keys. */
export function nextIndex(key: string, current: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  if (key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}
