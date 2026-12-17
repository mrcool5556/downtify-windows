// A pasted playlist or album link: the server downloads all of it in its
// queue (closing the app doesn't stop it). The card can also like the songs
// or put them in one of your playlists; the server can't do that when a song
// arrives, so the app does it after each sync, as songs show up in the
// library. Jobs survive a restart (localStorage).

import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Track, api, playerApi, playlistsApi } from "./api";
import { OnlineSong, discoverApi, invalidateLibraryIndex, libraryIndex, songArtist, songKey } from "./discover";
import { likeBus } from "./likeBus";

export type LinkKind = "playlist" | "album";

export interface LinkJob {
  id: string;
  url: string;
  kind: LinkKind;
  /** "Spotify", "YouTube Music", "Deezer". */
  source: string;
  phase: "reading" | "sending" | "running" | "finished" | "failed";
  name: string;
  subtitle: string;
  cover: string;
  /** Songs in the link. */
  total: number;
  /** Files of the songs the library already had. */
  owned: string[];
  /** Songs the server was asked to download. */
  songs: { id: string; key: string }[];
  /** Library files of downloaded songs, by song id (seen in the queue). */
  files: Record<string, string>;
  /** How many the server took on. */
  queued: number;
  progress: { done: number; failed: number; active: number };
  cancelled: number;
  finishedAt: number;
  like: boolean;
  playlist: string | null;
  /** Song keys already liked / added to `playlist`. */
  liked: string[];
  added: string[];
  error: string;
  at: number;
  /** The card has been put away (finished and shown). */
  hidden: boolean;
}

const KEY = "downtify.linkJobs";
const KEEP = 14 * 24 * 3600 * 1000;

function load(): Record<string, LinkJob> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, LinkJob>;
    for (const k of Object.keys(all)) {
      const j = all[k];
      // A read or send cut short by closing the app never reached the queue.
      if (j.phase === "reading" || j.phase === "sending") delete all[k];
      else if (Date.now() - j.at > KEEP) delete all[k];
    }
    return all;
  } catch {
    return {};
  }
}

let jobs: Record<string, LinkJob> = load();
const listeners = new Set<() => void>();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(jobs));
  } catch {
    /* fine */
  }
  jobs = { ...jobs };
  for (const l of listeners) l();
  schedulePoll();
}

function put(j: LinkJob) {
  jobs[j.id] = { ...j };
  save();
}

export function useLinkJobs(): LinkJob[] {
  const all = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => jobs,
  );
  return Object.values(all).sort((a, b) => a.at - b.at);
}

// ── Which links go this way ──

/** A playlist or album link (not a single song), and where it is from. */
export function collectionLink(url: string): { kind: LinkKind; source: string } | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname;
  if (host === "open.spotify.com") {
    const m = /\/(playlist|album)\//.exec(path);
    return m ? { kind: m[1] as LinkKind, source: "Spotify" } : null;
  }
  if (host === "music.youtube.com" || host === "youtube.com" || host === "m.youtube.com") {
    const source = host === "music.youtube.com" ? "YouTube Music" : "YouTube";
    if (path.startsWith("/browse/MPREb")) return { kind: "album", source };
    // A song played from a playlist (watch?v=…&list=…) is still one song.
    if (path === "/playlist" && u.searchParams.get("list")) {
      const list = u.searchParams.get("list") || "";
      return { kind: list.startsWith("OLAK5uy") ? "album" : "playlist", source };
    }
    return null;
  }
  if (host === "deezer.com" || host.endsWith(".deezer.com")) {
    const m = /\/(playlist|album)\//.exec(path);
    return m ? { kind: m[1] as LinkKind, source: "Deezer" } : null;
  }
  return null;
}

// ── Starting ──

interface Resolved {
  kind?: string;
  name?: string;
  subtitle?: string;
  cover_url?: string;
  year?: string | number;
  tracks?: OnlineSong[];
}

interface BatchReply {
  job_ids?: string[];
  count?: number;
  already_in_library?: { input_index?: number; song_id?: string; filename?: string }[];
}

/** Read the link and hand every song the library lacks to the server. */
export async function startLink(url: string): Promise<void> {
  const link = collectionLink(url);
  if (!link) throw new Error("Not a playlist or album link");
  const id = `L${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const job: LinkJob = {
    id,
    url: url.trim(),
    kind: link.kind,
    source: link.source,
    phase: "reading",
    name: "",
    subtitle: "",
    cover: "",
    total: 0,
    owned: [],
    songs: [],
    files: {},
    queued: 0,
    progress: { done: 0, failed: 0, active: 0 },
    cancelled: 0,
    finishedAt: 0,
    like: false,
    playlist: null,
    liked: [],
    added: [],
    error: "",
    at: Date.now(),
    hidden: false,
  };
  put(job);
  try {
    const r = await discoverApi<Resolved>("GET", `/api/url/resolve?url=${encodeURIComponent(job.url)}`);
    const tracks = r.tracks ?? [];
    if (!tracks.length) throw new Error("The server found no songs behind this link");
    // The server says what it is; trust it over the link's look.
    const kind: LinkKind = r.kind === "album" ? "album" : r.kind === "playlist" ? "playlist" : link.kind;
    Object.assign(job, {
      kind,
      phase: "sending",
      name: r.name || tracks[0].album_name || "This link",
      subtitle: r.subtitle || "",
      cover: r.cover_url || tracks.find((t) => t.cover_url)?.cover_url || "",
      total: tracks.length,
    });
    put(job);
    const songs = tracks.map((s, i) => ({
      ...s,
      downtify_link: id,
      downtify_track_order: i + 1,
      ...(kind === "playlist" ? { downtify_playlist_url: job.url } : {}),
    }));
    const body: Record<string, unknown> = { songs, skip_if_in_library: true, cover_url: job.cover };
    if (kind === "playlist") {
      // Like the server's own page: it makes a playlist of the same name and
      // fills it as the songs arrive.
      body.playlist_url = job.url;
      body.playlist_name = job.name;
    } else {
      body.generate_m3u = false;
    }
    const reply = await discoverApi<BatchReply>("POST", "/api/download/batch", body);
    const ownedIdx = new Set<number>();
    for (const a of reply.already_in_library ?? []) {
      if (typeof a.input_index === "number") ownedIdx.add(a.input_index);
      if (a.filename) job.owned.push(a.filename);
    }
    job.songs = tracks
      .map((s, i) => ({ s, i }))
      .filter(({ i }) => !ownedIdx.has(i))
      .map(({ s }) => ({ id: String(s.song_id ?? ""), key: songKey(s.name, songArtist(s)) }));
    const count = reply.count ?? job.songs.length;
    job.queued = count;
    job.progress = { done: 0, failed: 0, active: count };
    job.phase = count > 0 ? "running" : "finished";
    if (count === 0) job.finishedAt = Date.now();
    put(job);
    if (count > 0) pollSoon(1500);
  } catch (e) {
    put({ ...job, phase: "failed", error: String(e).replace(/^Error: /, "") });
    throw e;
  }
}

// ── Progress from the server queue ──

interface QueueJob {
  song?: { song_id?: string; downtify_link?: string };
  status?: string;
  filename?: string;
}

let pollTimer: ReturnType<typeof setTimeout> | null = null;
let polling = false;

const running = () => Object.values(jobs).filter((j) => j.phase === "running");

function schedulePoll() {
  if (pollTimer || polling || !running().length) return;
  pollTimer = setTimeout(poll, 10_000);
}

function pollSoon(ms: number) {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, ms);
}

async function poll() {
  pollTimer = null;
  const live = running();
  if (!live.length) return;
  polling = true;
  let finishedAny = false;
  try {
    const q = await discoverApi<QueueJob[]>("GET", "/api/queue");
    const list = Array.isArray(q) ? q : [];
    for (const j of live) {
      const mine = list.filter((x) => x.song?.downtify_link === j.id);
      let active = 0;
      let failed = 0;
      const files = { ...j.files };
      for (const x of mine) {
        if (x.status === "queued" || x.status === "downloading") active++;
        else if (x.status === "error") failed++;
        else if (x.status === "done" && x.filename && x.song?.song_id) files[x.song.song_id] = x.filename;
      }
      // Jobs that left the queue (cleared, or cancelled) count as finished.
      const done = Math.max(0, j.queued - active - failed - j.cancelled);
      const next: LinkJob = { ...j, files, progress: { done, failed, active } };
      if (active === 0) {
        next.phase = "finished";
        next.finishedAt = Date.now();
        finishedAny = true;
      }
      jobs[j.id] = next;
    }
    save();
  } catch {
    /* offline for now: try again later */
  } finally {
    polling = false;
    schedulePoll();
  }
  if (finishedAny) window.dispatchEvent(new CustomEvent("downtify-sync-request"));
}

// Pick up where we left off after a restart.
setTimeout(() => running().length && pollSoon(0), 3000);

// ── Liked / playlist ──

export function setLike(id: string, on: boolean) {
  const j = jobs[id];
  if (!j) return;
  put({ ...j, like: on, error: "" });
  applyLinkTargets().catch(() => {});
}

export function setPlaylist(id: string, name: string | null) {
  const j = jobs[id];
  if (!j) return;
  put({ ...j, playlist: name, added: name === j.playlist ? j.added : [], error: "" });
  applyLinkTargets().catch(() => {});
}

/** Make a new playlist and send the songs there. */
export async function newPlaylist(id: string, name: string): Promise<void> {
  await playlistsApi.create(name);
  setPlaylist(id, name.trim());
}

/** Does any job still have songs to like or add once they arrive? */
export function linkTargetsWaiting(): boolean {
  return Object.values(jobs).some((j) => (j.like || j.playlist) && !targetsComplete(j));
}

/** A song whose library copy can't be matched shouldn't keep the app
 *  syncing for days: stop looking 6 hours after the download finished. */
const GIVE_UP = 6 * 3600 * 1000;

function targetsComplete(j: LinkJob): boolean {
  if (j.phase !== "finished") return false;
  if (Date.now() - j.finishedAt > GIVE_UP) return true;
  const want = j.owned.length + j.progress.done;
  return (!j.like || j.liked.length >= want) && (!j.playlist || j.added.length >= want);
}

let applying: Promise<number> | null = null;

/** After a sync (and when a choice is made): like / add the songs that are
 *  in the library now. Returns how many songs were handled. */
export function applyLinkTargets(): Promise<number> {
  if (applying) return applying.then(() => applyLinkTargets());
  applying = applyAll().finally(() => {
    applying = null;
  });
  return applying;
}

async function applyAll(): Promise<number> {
  const todo = Object.values(jobs).filter((j) => (j.like || j.playlist) && !targetsComplete(j));
  if (!todo.length) return 0;
  invalidateLibraryIndex();
  const idx = await libraryIndex();
  let n = 0;
  for (const j0 of todo) {
    const j = { ...j0, liked: [...j0.liked], added: [...j0.added] };
    // Every song of the link that is in the library now, by a key that stays
    // the same between runs: the file for owned ones, the song for the rest.
    const here: { key: string; track: Track }[] = [];
    for (const f of j.owned) {
      const t = await api.trackForFile(f).catch(() => null);
      if (t) here.push({ key: `file:${f}`, track: t });
    }
    for (const s of j.songs) {
      const f = j.files[s.id];
      const t = (f ? await api.trackForFile(f).catch(() => null) : null) ?? idx.get(s.key) ?? null;
      if (t) here.push({ key: `song:${s.id || s.key}`, track: t });
    }
    if (j.like) {
      const liked = new Set(j.liked);
      for (const h of here) {
        if (liked.has(h.key)) continue;
        try {
          if (!h.track.liked) {
            const on = await playerApi.setLike(h.track.id, true);
            likeBus.emit(h.track.id, on);
          }
          liked.add(h.key);
          n++;
        } catch {
          /* next sync */
        }
      }
      j.liked = [...liked];
    }
    if (j.playlist) {
      const added = new Set(j.added);
      const fresh = here.filter((h) => !added.has(h.key));
      if (fresh.length) {
        try {
          await playlistsApi.editTracks(j.playlist, fresh.map((h) => h.track.id), []);
          for (const h of fresh) added.add(h.key);
          n += fresh.length;
          j.error = "";
        } catch (e) {
          j.error = String(e).replace(/^Error: /, "");
        }
      }
      j.added = [...added];
    }
    jobs[j.id] = j;
  }
  save();
  return n;
}

// ── Cancel / put away ──

/** Take this link's waiting songs off the server queue (needs the sign-in). */
export async function cancelLink(id: string): Promise<number> {
  const j = jobs[id];
  if (!j) return 0;
  const q = await discoverApi<QueueJob[]>("GET", "/api/queue");
  const waiting = (Array.isArray(q) ? q : [])
    .filter((x) => x.song?.downtify_link === id && x.status === "queued" && x.song?.song_id)
    .map((x) => String(x.song!.song_id));
  const removed = waiting.length ? await invoke<number>("cancel_downloads", { songIds: waiting }) : 0;
  const cur = jobs[id];
  if (cur) {
    jobs[id] = { ...cur, cancelled: cur.cancelled + removed };
    save();
  }
  pollSoon(500);
  return removed;
}

/** The card was shown finished: put it away (targets still apply later). */
export function hideLink(id: string) {
  const j = jobs[id];
  if (!j) return;
  if (j.phase === "failed" || ((!j.like && !j.playlist) || targetsComplete(j))) delete jobs[id];
  else jobs[id] = { ...j, hidden: true };
  save();
}
