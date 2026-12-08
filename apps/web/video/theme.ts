import type { StopKind, Trip } from "../../../agent/lib/trip";

export type VideoTheme = {
  /** Sea / page background, top → bottom. */
  bg: [string, string];
  land: string;
  landActive: string;
  border: string;
  ghost: string;
  route: string;
  routeGlow: string;
  accent: string;
  accent2: string;
  text: string;
  muted: string;
  cardBg: string;
  cardBorder: string;
  chipBg: string;
  chipText: string;
  /** Solid colour used for top/bottom legibility scrims. */
  scrim: string;
};

export const THEMES: Record<Trip["vibe"], VideoTheme> = {
  coast: {
    bg: ["#04262e", "#0b4f5c"],
    land: "rgba(233, 214, 176, 0.13)",
    landActive: "rgba(240, 214, 160, 0.28)",
    border: "rgba(250, 236, 205, 0.28)",
    ghost: "rgba(253, 246, 233, 0.28)",
    route: "#ffd8a0",
    routeGlow: "#ff9f7a",
    accent: "#ffc48a",
    accent2: "#5eead4",
    text: "#fdf6e9",
    muted: "rgba(253, 246, 233, 0.72)",
    cardBg: "#072f37",
    cardBorder: "rgba(255, 216, 160, 0.28)",
    chipBg: "#ffc48a",
    chipText: "#06323b",
    scrim: "#03222a",
  },
  alpine: {
    bg: ["#081427", "#1a3556"],
    land: "rgba(222, 236, 250, 0.11)",
    landActive: "rgba(200, 228, 255, 0.24)",
    border: "rgba(222, 236, 250, 0.3)",
    ghost: "rgba(255, 255, 255, 0.26)",
    route: "#ffffff",
    routeGlow: "#7cc4ff",
    accent: "#9fd8ff",
    accent2: "#e0f2fe",
    text: "#ffffff",
    muted: "rgba(226, 240, 255, 0.74)",
    cardBg: "#0d1e36",
    cardBorder: "rgba(159, 216, 255, 0.3)",
    chipBg: "#9fd8ff",
    chipText: "#081427",
    scrim: "#060f1e",
  },
  city: {
    bg: ["#07041a", "#1b0b38"],
    land: "rgba(124, 92, 255, 0.12)",
    landActive: "rgba(168, 120, 255, 0.26)",
    border: "rgba(190, 160, 255, 0.34)",
    ghost: "rgba(255, 255, 255, 0.22)",
    route: "#ff4fb0",
    routeGlow: "#ff2e9a",
    accent: "#29e6ff",
    accent2: "#ff4fb0",
    text: "#ffffff",
    muted: "rgba(230, 222, 255, 0.72)",
    cardBg: "#120a2a",
    cardBorder: "rgba(41, 230, 255, 0.32)",
    chipBg: "#29e6ff",
    chipText: "#07041a",
    scrim: "#05030f",
  },
  countryside: {
    bg: ["#0c2212", "#1f4723"],
    land: "rgba(205, 232, 160, 0.12)",
    landActive: "rgba(220, 240, 160, 0.26)",
    border: "rgba(235, 245, 205, 0.28)",
    ghost: "rgba(251, 247, 232, 0.26)",
    route: "#ffd45c",
    routeGlow: "#ffb020",
    accent: "#ffd45c",
    accent2: "#a3e635",
    text: "#fbf7e8",
    muted: "rgba(251, 247, 232, 0.74)",
    cardBg: "#10301a",
    cardBorder: "rgba(255, 212, 92, 0.3)",
    chipBg: "#ffd45c",
    chipText: "#10301a",
    scrim: "#08180c",
  },
  mixed: {
    bg: ["#1a0f33", "#6b2148"],
    land: "rgba(255, 226, 210, 0.12)",
    landActive: "rgba(255, 196, 160, 0.26)",
    border: "rgba(255, 226, 210, 0.3)",
    ghost: "rgba(255, 240, 230, 0.26)",
    route: "#ffe08a",
    routeGlow: "#ff7a3d",
    accent: "#ffb057",
    accent2: "#ff6b8b",
    text: "#fff7f0",
    muted: "rgba(255, 238, 228, 0.74)",
    cardBg: "#2a1236",
    cardBorder: "rgba(255, 176, 87, 0.32)",
    chipBg: "#ffb057",
    chipText: "#2a1236",
    scrim: "#150a26",
  },
};

export function getTheme(vibe: Trip["vibe"]): VideoTheme {
  return THEMES[vibe] ?? THEMES.mixed;
}

export const KIND_META: Record<StopKind, { emoji: string; label: string }> = {
  start: { emoji: "🚩", label: "Start" },
  sight: { emoji: "🏛️", label: "Sight" },
  food: { emoji: "🍽️", label: "Food" },
  charge: { emoji: "⚡", label: "Charge" },
  overnight: { emoji: "🌙", label: "Overnight" },
  end: { emoji: "🏁", label: "Finish" },
};

/** Fallback photo gradients, keyed by stop kind. */
export const KIND_GRADIENT: Record<StopKind, [string, string]> = {
  start: ["#f97316", "#db2777"],
  sight: ["#6366f1", "#06b6d4"],
  food: ["#f59e0b", "#ef4444"],
  charge: ["#22c55e", "#0ea5e9"],
  overnight: ["#312e81", "#7c3aed"],
  end: ["#db2777", "#7c3aed"],
};

export const FONT_STACK =
  'var(--font-sans, "Geist"), "Geist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
