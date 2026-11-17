// In-app navigation history: a stack of views with back / forward,
// shared by the top bar and the Library.

import { useSyncExternalStore } from "react";

export type Section = "home" | "tracks" | "albums" | "artists" | "playlists" | "downloads" | "settings" | "search" | "discover" | "collection";

export interface View {
  section: Section;
  /** Album / artist / playlist scope; shape owned by the Library. */
  scope: Record<string, unknown>;
  search: string;
  /** Settings tab, when section is "settings". */
  tab?: string;
}

const HOME: View = { section: "home", scope: {}, search: "" };

let stack: View[] = [HOME];
let pos = 0;
const listeners = new Set<() => void>();
let snapshot = { view: HOME, canBack: false, canForward: false };

function publish() {
  snapshot = { view: stack[pos], canBack: pos > 0, canForward: pos < stack.length - 1 };
  for (const l of listeners) l();
}

function same(a: View, b: View) {
  return a.section === b.section && a.search === b.search && a.tab === b.tab && JSON.stringify(a.scope) === JSON.stringify(b.scope);
}

/** Asked before every move; returns true to hold it (it calls go() later if allowed). */
type Guard = (to: View, go: () => void) => boolean;
let guard: Guard | null = null;
function guarded(to: View, go: () => void) {
  if (guard && guard(to, go)) return;
  go();
}

export const nav = {
  /** Let something (unsaved Theme changes) hold navigation; null to remove. */
  setGuard(g: Guard | null) {
    guard = g;
  },
  /** Go somewhere new (adds a history entry). */
  push(v: View) {
    if (same(stack[pos], v)) return;
    guarded(v, () => {
      stack = stack.slice(0, pos + 1);
      stack.push(v);
      if (stack.length > 100) stack.shift();
      pos = stack.length - 1;
      publish();
    });
  },
  /** Change the current entry without adding history (search typing). */
  replace(v: View) {
    guarded(v, () => {
      stack[pos] = v;
      publish();
    });
  },
  back() {
    if (pos > 0)
      guarded(stack[pos - 1], () => {
        pos--;
        publish();
      });
  },
  forward() {
    if (pos < stack.length - 1)
      guarded(stack[pos + 1], () => {
        pos++;
        publish();
      });
  },
  current: () => stack[pos],
};

export function useNav() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => snapshot,
  );
}
