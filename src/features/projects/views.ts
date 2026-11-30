import type { Messages } from "@/i18n/it";

export type ProjectViewKey = keyof Messages["project"]["views"];

/** Project view tabs in display order. Board and calendar ship with M2 PR 2. */
export const PROJECT_VIEWS: { key: ProjectViewKey; enabled: boolean }[] = [
  { key: "table", enabled: true },
  { key: "board", enabled: false },
  { key: "timeline", enabled: true },
  { key: "calendar", enabled: false },
];
