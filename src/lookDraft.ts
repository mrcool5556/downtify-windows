// Unsaved Theme-page changes. Picks on the Theme page show live; the look you
// had before stays remembered here until you press Save look (keep the new
// one) or Undo changes (bring the old one back). Leaving the Theme page with
// unsaved changes asks first (see nav.setGuard and the dialog in SettingsView).

import { useSyncExternalStore } from "react";
import { LayoutPrefs, layoutNow, onLayout, setLayout } from "./layout";
import { View, nav } from "./nav";

/** The parts of the layout the Theme page changes. */
const KEYS = [
  "theme",
  "controlStyle",
  "miniTheme",
  "miniStyle",
  "darkPick",
  "lightPick",
  "advanced",
  "show",
  "shape",
  "rows",
  "look",
  "miniLook",
  "miniDepth",
  "toneLooks",
] as const satisfies readonly (keyof LayoutPrefs)[];
type Look = Pick<LayoutPrefs, (typeof KEYS)[number]>;

const STORE = "downtify.lookSaved";
const pick = (p: LayoutPrefs): Look => Object.fromEntries(KEYS.map((k) => [k, p[k]])) as Look;
/** JSON with object keys sorted: picking a setting away and back can reorder
 *  them (e.g. miniLook), which isn't a change. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x,
  );
const same = (a: Look, b: Look) => stable(a) === stable(b);

// Survives a restart, so tries made before closing the app can still be undone.
let saved: Look | null = (() => {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as Look) : null;
  } catch {
    return null;
  }
})();
let asking: (() => void) | null = null;
const listeners = new Set<() => void>();
let snap = { dirty: false, asking: false };

function publish() {
  const next = { dirty: !!saved && !same(saved, pick(layoutNow())), asking: !!asking };
  if (next.dirty !== snap.dirty || next.asking !== snap.asking) {
    snap = next;
    for (const l of listeners) l();
  }
}
onLayout(publish);
publish(); // unsaved tries from before a restart show straight away

function remember(look: Look | null) {
  saved = look;
  try {
    if (look) localStorage.setItem(STORE, JSON.stringify(look));
    else localStorage.removeItem(STORE);
  } catch {
    /* fine */
  }
  publish();
}

const onTheme = (v: View) => v.section === "settings" && v.tab === "theme";

export const lookDraft = {
  /** Theme page opened: remember the current look as the one to go back to. */
  begin() {
    if (!saved) remember(pick(layoutNow()));
    nav.setGuard((to, go) => {
      if (onTheme(to)) return false;
      if (!snap.dirty) {
        remember(null);
        return false;
      }
      asking = go;
      publish();
      return true;
    });
  },
  /** Keep the new look. */
  save() {
    remember(onTheme(nav.current()) ? pick(layoutNow()) : null);
    lookDraft.resolve();
  },
  /** Bring the last saved look back. */
  undo() {
    if (saved) setLayout({ ...saved });
    remember(onTheme(nav.current()) ? saved : null);
    lookDraft.resolve();
  },
  /** Leave the dialog: carry on to where you were going (after save/undo), or stay. */
  resolve(stay = false) {
    const go = asking;
    asking = null;
    publish();
    if (go && !stay) {
      remember(null);
      nav.setGuard(null);
      go();
    }
  },
};

export function useLookDraft() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => snap,
  );
}
