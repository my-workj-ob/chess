export const DEFAULT_PREFERENCES = {
  lang: "uz" as "uz" | "en",
  sound: true,
  haptics: true,
  theme: "mira" as "mira" | "slate" | "walnut",
  coordinates: true,
  legalMoves: true,
  animations: true,
  orientation: "white" as "white" | "black",
  showArrows: true,
  engineEnabled: true,
  depth: 15,
  multiPv: 2,
  playSide: "random" as "white" | "black" | "random",
  timeControl: "3+2",
  autoReview: true,
  notifyTelegram: true,
  sidebarCollapsed: false,
};

export type Preferences = typeof DEFAULT_PREFERENCES;
export const BOARD_THEMES = {
  mira: ["#e5deef", "#8877a8"],
  slate: ["#cfd8e0", "#6d8296"],
  walnut: ["#ead7b8", "#976e58"],
} as const;
