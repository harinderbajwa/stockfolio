/** Color themes a visitor can pick. The colors themselves are in src/app/themes.css. */
export type Theme = { id: string; name: string; dark: boolean; note?: string };

/** "auto" follows the device's light or dark setting. */
export const AUTO = "auto";
export const THEME_COOKIE = "sf_theme";

export const THEMES: Theme[] = [
  { id: "sea-glass", name: "Sea glass", dark: false },
  { id: "daylight", name: "Daylight", dark: false },
  { id: "paper", name: "Paper", dark: false },
  { id: "ocean", name: "Ocean mist", dark: false },
  { id: "meadow", name: "Meadow", dark: false },
  { id: "rose", name: "Rose", dark: false },
  { id: "lavender", name: "Lavender", dark: false },
  { id: "clear-day", name: "Clear day", dark: false, note: "Blue and orange, easier with color blindness" },
  { id: "sea-night", name: "Sea night", dark: true },
  { id: "midnight", name: "Midnight", dark: true },
  { id: "graphite", name: "Graphite", dark: true },
  { id: "deep-sea", name: "Deep sea", dark: true },
  { id: "forest", name: "Forest night", dark: true },
  { id: "plum", name: "Plum", dark: true },
  { id: "ember", name: "Ember", dark: true },
  { id: "clear-night", name: "Clear night", dark: true, note: "Blue and orange, easier with color blindness" },
  { id: "contrast", name: "High contrast", dark: true },
];

/** The theme id to put on <html>, or undefined to follow the device. */
export const validTheme = (id: string | undefined) => THEMES.find((t) => t.id === id)?.id;
