// Per-PC look-and-feel choices, remembered in localStorage.
import { useSyncExternalStore } from "react";
import { ASPECT_DEFAULTS, AspectKey, Aspects, ControlStyle, MINI_ASPECTS, StyleMix, ThemeId, migrateThemeId, themeById } from "./themes";

export type Density = "compact" | "comfortable" | "grid";
export type GroupKey = "play" | "skip" | "toggles" | "status" | "sliders" | "topbar";
export type GroupStyle = "follow" | ControlStyle;
export type ShowKey = "toggles" | "volume" | "download" | "heart";
/** Button corners: as designed (Modern round play, Heavy square keys), all round, or all square. */
export type ButtonShape = "default" | "round" | "square";
/** How selected songs and playlists stand out. */
export type RowStyle = "simple" | "highlight";
export const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "play", label: "Play key" },
  { key: "skip", label: "Previous and next" },
  { key: "toggles", label: "Shuffle and repeat" },
  { key: "status", label: "Heart and download" },
  { key: "sliders", label: "Seek and volume sliders" },
  { key: "topbar", label: "Top bar buttons and search" },
];

/** Everything but the colours, remembered per light/dark side. */
export interface ToneLook {
  buttons: ControlStyle;
  look: Aspects;
  /** Advanced per-part button styles (older saves may not have it). */
  advanced?: Record<GroupKey, GroupStyle>;
}

export interface LayoutPrefs {
  density: Density;
  rowArt: boolean;
  /** Colour theme of the full window. */
  theme: ThemeId;
  /** Modern (flat) or Heavy (beveled keys in a metal lip). */
  controlStyle: ControlStyle;
  /** The mini player's own theme and style; "" means same as the window. */
  miniTheme: ThemeId | "";
  miniStyle: ControlStyle | "";
  /** What the sun / moon button switches between. */
  darkPick: ThemeId;
  lightPick: ThemeId;
  sidebarCollapsed: boolean;
  /** Admin accounts receive every user's playlist; show them in their own section. */
  showOthersPlaylists: boolean;
  /** Per-group override of the control style ("follow" = the main choice). */
  advanced: Record<GroupKey, GroupStyle>;
  /** Optional player items; false hides them everywhere. */
  show: Record<ShowKey, boolean>;
  shape: ButtonShape;
  rows: RowStyle;
  /** Fonts, corners, windows, lip, text fields and switches (the design library's mix). */
  look: Aspects;
  /** The mini player's own fonts, corners and lip; a missing key means same as the window. */
  miniLook: Partial<Aspects>;
  /** How deep the mini sits when its window is Soft inset or Indented, in px. */
  miniDepth: number;
  /** The style used with dark themes and with light themes; sun/moon swaps between them. */
  toneLooks: { dark?: ToneLook; light?: ToneLook };
  /** Built-in presets the user removed from the Presets card (by name). */
  hiddenPresets: string[];
  /** Mixes the user saved by name. */
  mixes: { name: string; mix: StyleMix }[];
}

const KEY = "downtify.layout";
const DEFAULTS: LayoutPrefs = {
  density: "compact",
  rowArt: true,
  theme: "downtify",
  controlStyle: "modern",
  miniTheme: "",
  miniStyle: "",
  darkPick: "downtify",
  lightPick: "studio-light",
  sidebarCollapsed: false,
  showOthersPlaylists: false,
  advanced: { play: "follow", skip: "follow", toggles: "follow", status: "follow", sliders: "follow", topbar: "follow" },
  show: { toggles: true, volume: true, download: true, heart: true },
  shape: "default",
  rows: "simple",
  look: ASPECT_DEFAULTS,
  miniLook: {},
  miniDepth: 10,
  toneLooks: {},
  hiddenPresets: [],
  mixes: [],
};

let prefs: LayoutPrefs = load();
const listeners = new Set<() => void>();
/** The current prefs, outside React. */
export const layoutNow = () => prefs;
/** Run fn after every change; returns an unsubscribe. */
export function onLayout(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let miniActive = false;

function load(): LayoutPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<LayoutPrefs>) : {};
    const p = { ...DEFAULTS, ...saved };
    return {
      ...p,
      theme: migrateThemeId(p.theme as string),
      miniTheme: p.miniTheme ? migrateThemeId(p.miniTheme as string) : "",
      darkPick: migrateThemeId(p.darkPick as string),
      lightPick: migrateThemeId(p.lightPick as string),
      advanced: { ...DEFAULTS.advanced, ...(saved.advanced ?? {}) },
      show: { ...DEFAULTS.show, ...(saved.show ?? {}) },
      look: { ...ASPECT_DEFAULTS, ...(saved.look ?? {}) },
      miniLook: saved.miniLook && typeof saved.miniLook === "object" ? saved.miniLook : {},
      toneLooks: saved.toneLooks && typeof saved.toneLooks === "object" ? saved.toneLooks : {},
      hiddenPresets: Array.isArray(saved.hiddenPresets) ? saved.hiddenPresets : [],
      mixes: Array.isArray(saved.mixes) ? saved.mixes.map((m) => ({ ...m, mix: { ...m.mix, theme: migrateThemeId(m.mix?.theme), look: { ...ASPECT_DEFAULTS, ...(m.mix?.look ?? {}) } } })) : [],
    };
  } catch {
    return DEFAULTS;
  }
}

/** The theme and style in force right now (the mini may override them). */
export function effectiveLook(p: LayoutPrefs = prefs, mini = miniActive): { theme: ThemeId; style: ControlStyle } {
  if (mini) return { theme: p.miniTheme || p.theme, style: p.miniStyle || p.controlStyle };
  return { theme: p.theme, style: p.controlStyle };
}

/** A group's style right now: its override, or the main / mini choice. */
export function groupStyle(g: GroupKey, p: LayoutPrefs = prefs, mini = miniActive): ControlStyle {
  const a = p.advanced[g];
  return a === "follow" ? effectiveLook(p, mini).style : a;
}

function applyTheme() {
  const { theme, style } = effectiveLook();
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.tone = themeById(theme).tone;
  root.dataset.style = style;
  for (const g of GROUPS) root.setAttribute(`data-s-${g.key}`, groupStyle(g.key));
  for (const k of ["toggles", "volume", "download", "heart"] as ShowKey[]) root.toggleAttribute(`data-hide-${k}`, !prefs.show[k]);
  root.dataset.shape = prefs.shape;
  root.dataset.rows = prefs.rows;
  // The mix: each aspect is an attribute; "theme" leaves it off (the theme's own look).
  const look = miniActive ? { ...prefs.look, ...prefs.miniLook } : prefs.look;
  root.style.setProperty("--inset-depth", `${prefs.miniDepth}px`);
  for (const k of Object.keys(ASPECT_DEFAULTS) as AspectKey[]) {
    const v = look[k];
    if (v === "theme") root.removeAttribute(`data-${k}`);
    else root.setAttribute(`data-${k}`, v);
  }
}
applyTheme();

/** The app tells us when it switches between the full window and the mini. */
export function setMiniActive(on: boolean) {
  if (miniActive === on) return;
  miniActive = on;
  applyTheme();
}

const snapshotLook = (p: LayoutPrefs): ToneLook => ({ buttons: p.controlStyle, look: p.look, advanced: p.advanced });

export function setLayout(patch: Partial<LayoutPrefs>) {
  // A plain theme pick from the other side (dark <-> light) works like
  // sun/moon: keep the side you leave, and bring the other side's look.
  // Presets and saved mixes set the style themselves, so they don't swap.
  if (patch.theme && !patch.controlStyle && !patch.look && !patch.advanced) {
    const from = themeById(prefs.theme).tone;
    const to = themeById(patch.theme).tone;
    if (from !== to) {
      prefs = { ...prefs, toneLooks: { ...prefs.toneLooks, [from]: snapshotLook(prefs) } };
      const saved = prefs.toneLooks[to];
      if (saved) {
        patch = {
          ...patch,
          controlStyle: saved.buttons,
          look: { ...ASPECT_DEFAULTS, ...saved.look },
          ...(saved.advanced ? { advanced: { ...DEFAULTS.advanced, ...saved.advanced } } : {}),
        };
      }
    }
  }
  prefs = { ...prefs, ...patch };
  // Picking a theme also records it as your dark or light choice for the sun button.
  if (patch.theme) {
    if (themeById(patch.theme).tone === "dark") prefs.darkPick = patch.theme;
    else prefs.lightPick = patch.theme;
  }
  // Whatever style is on now is remembered as this side's (dark or light) look.
  if (patch.theme || patch.controlStyle || patch.look || patch.advanced) {
    const side = themeById(prefs.theme).tone;
    prefs.toneLooks = { ...prefs.toneLooks, [side]: snapshotLook(prefs) };
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* fine */
  }
  applyTheme();
  for (const l of listeners) l();
}

export function useLayout(): LayoutPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => prefs,
  );
}

const ICONS: Record<Density, { title: string; svg: JSX.Element }> = {
  compact: {
    title: "Compact rows",
    svg: (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <rect x="2" y="3" width="12" height="1.6" rx="0.8" fill="currentColor" />
        <rect x="2" y="7.2" width="12" height="1.6" rx="0.8" fill="currentColor" />
        <rect x="2" y="11.4" width="12" height="1.6" rx="0.8" fill="currentColor" />
      </svg>
    ),
  },
  comfortable: {
    title: "Roomier rows",
    svg: (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <rect x="2" y="2.5" width="12" height="4.5" rx="1.2" fill="currentColor" />
        <rect x="2" y="9" width="12" height="4.5" rx="1.2" fill="currentColor" />
      </svg>
    ),
  },
  grid: {
    title: "Tiles",
    svg: (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <rect x="2" y="2" width="5" height="5" rx="1" fill="currentColor" />
        <rect x="9" y="2" width="5" height="5" rx="1" fill="currentColor" />
        <rect x="2" y="9" width="5" height="5" rx="1" fill="currentColor" />
        <rect x="9" y="9" width="5" height="5" rx="1" fill="currentColor" />
      </svg>
    ),
  },
};

export function DensityPicker({ small }: { small?: boolean }) {
  const { density } = useLayout();
  return (
    <div className={`seg ${small ? "seg-small" : ""}`} role="radiogroup" aria-label="List layout">
      {(Object.keys(ICONS) as Density[]).map((d) => (
        <button key={d} className={density === d ? "on" : ""} onClick={() => setLayout({ density: d })} title={ICONS[d].title}>
          {ICONS[d].svg}
        </button>
      ))}
    </div>
  );
}

/** Sun/moon: swap to the other side's whole look (its colours and its style,
 *  see setLayout). A side never styled starts with the style you have now. */
export function switchTone() {
  const tone = themeById(prefs.theme).tone;
  setLayout({ theme: tone === "dark" ? prefs.lightPick : prefs.darkPick });
}

export function ThemeToggle() {
  const p = useLayout();
  const tone = themeById(p.theme).tone;
  const next = tone === "dark" ? p.lightPick : p.darkPick;
  return (
    <button className="icon" onClick={switchTone} title={`Switch to your ${tone === "dark" ? "light" : "dark"} look (${themeById(next).name})`}>
      {tone === "dark" ? "☀" : "☾"}
    </button>
  );
}

/** The main window's whole look right now, as a mix. */
export function currentMix(p: LayoutPrefs = prefs): StyleMix {
  return { theme: p.theme, buttons: p.controlStyle, look: p.look };
}

/** Put a preset or saved mix on the main window. */
export function applyMix(m: StyleMix) {
  setLayout({ theme: m.theme, controlStyle: m.buttons, look: { ...ASPECT_DEFAULTS, ...m.look } });
}

/** Give the mini player a preset's or saved mix's whole look. */
export function applyMixToMini(m: StyleMix) {
  const miniLook: Partial<Aspects> = {};
  for (const k of MINI_ASPECTS) (miniLook as Record<string, string>)[k] = m.look[k];
  setLayout({ miniTheme: m.theme, miniStyle: m.buttons, miniLook });
}
