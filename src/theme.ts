// Settings → Theme: dark, Foxhole's look since its start, light, or as the system is. The desktop and phone apps share
// one (settings.json's `theme`), each drawing it its own way: the window in gui/renderer (theme.js, style.css), Android
// in Theme.kt. The terminal UI has its own (`terminalTheme`), as a light window often sits beside a dark terminal:
// System there is the terminal's own background (termtheme.ts).
//
// Foxhole starts dark everywhere, where the system or the terminal is light too: only a pick changes it.

export type Theme = "dark" | "light" | "system";

export const THEMES: readonly Theme[] = ["dark", "light", "system"];

/** The theme till one's picked, the apps' and the terminal's (theme.js and Look.kt have their own copy, for before the core is up). */
export const FIRST_THEME: Theme = "dark";

/** The theme a file holds or a screen asks for, or undefined for none (the default's then). One picked is kept, the default's too. Pure. */
export const parseTheme = (v: unknown): Theme | undefined => THEMES.find((t) => t === v);
