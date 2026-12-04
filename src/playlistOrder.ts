// How the sidebar orders playlists: A–Z (as the server sends them), recently added, or the
// user's own drag order. Kept on this PC only; the server has no order for the playlist list.
import { useSyncExternalStore } from "react";
import type { PlaylistSummary } from "./api";

export type PlaylistSort = "az" | "recent" | "custom";
export const SORT_LABELS: Record<PlaylistSort, string> = { custom: "Custom", recent: "Recently added", az: "A–Z" };

interface State {
  sort: PlaylistSort;
  /** Custom order, as playlist keys. Playlists not in it go to the bottom. */
  order: string[];
  /** When this PC first saw each playlist (ms); 0 = it was there before dates were kept. */
  seen: Record<string, number> | null;
}

const KEY = "downtify.playlistOrder";
let state: State = load();
const listeners = new Set<() => void>();

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && typeof s === "object")
      return {
        sort: s.sort === "recent" || s.sort === "custom" ? s.sort : "az",
        order: Array.isArray(s.order) ? s.order.filter((k: unknown) => typeof k === "string") : [],
        seen: s.seen && typeof s.seen === "object" ? s.seen : null,
      };
  } catch {
    /* fall through to defaults */
  }
  return { sort: "az", order: [], seen: null };
}

function save(next: State) {
  state = next;
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((l) => l());
}

export function usePlaylistOrder(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const plKey = (p: PlaylistSummary) => `${(p.owner || "").toLowerCase()}/${p.name}`;

/** Note when playlists first appear. The very first time, everything already there gets 0 (no date). */
export function notePlaylists(list: PlaylistSummary[]) {
  if (!list.length) return;
  const first = state.seen === null;
  const seen = { ...(state.seen || {}) };
  const now = Date.now();
  let changed = first;
  for (const p of list) {
    const k = plKey(p);
    if (!(k in seen)) {
      seen[k] = first ? 0 : now;
      changed = true;
    }
  }
  if (changed) save({ ...state, seen });
}

export function setSort(sort: PlaylistSort, startOrder?: string[]) {
  save({ ...state, sort, order: startOrder ? mergeOrder(startOrder) : state.order });
}

/** Put `keys` (one section, in its new order) into the saved order, keeping other sections' entries. */
function mergeOrder(keys: string[]): string[] {
  const set = new Set(keys);
  return [...keys, ...state.order.filter((k) => !set.has(k))];
}

/** Save a section's new order and switch to Custom. */
export function saveOrder(keys: string[]) {
  save({ ...state, sort: "custom", order: mergeOrder(keys) });
}

/** Keep a renamed playlist's place and date. */
export function renameKey(from: string, to: string) {
  const seen = state.seen ? { ...state.seen } : null;
  if (seen && from in seen) {
    seen[to] = seen[from];
    delete seen[from];
  }
  save({ ...state, order: state.order.map((k) => (k === from ? to : k)), seen });
}

/** Order one sidebar section. Liked Songs always stays first. */
export function sortSection(items: PlaylistSummary[], s: State): PlaylistSummary[] {
  const liked = items.filter((p) => p.liked);
  const rest = items.filter((p) => !p.liked);
  if (s.sort === "recent") {
    const at = (p: PlaylistSummary) => s.seen?.[plKey(p)] ?? 0;
    rest.sort((a, b) => at(b) - at(a)); // stable: undated ones keep A–Z below
  } else if (s.sort === "custom") {
    const pos = new Map(s.order.map((k, i) => [k, i]));
    const at = (p: PlaylistSummary) => pos.get(plKey(p)) ?? Number.MAX_SAFE_INTEGER;
    const seen = (p: PlaylistSummary) => s.seen?.[plKey(p)] ?? 0;
    rest.sort((a, b) => at(a) - at(b) || seen(a) - seen(b)); // new ones go to the bottom, newest last
  }
  return [...liked, ...rest];
}
