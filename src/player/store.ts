// The player: one HTML5 audio element, a queue, and the bookkeeping
// around it (persistence, listens, now-playing, Windows media keys).
// Framework-free; React reads it through usePlayer().

import { listen } from "@tauri-apps/api/event";
import { Track, api, homeApi, localTrackUrl, playerApi } from "../api";
import { libraryIndex, onlineSource, prefetchStream, similarTo, songKey, toTrack } from "../discover";
import { invoke } from "@tauri-apps/api/core";

export type Repeat = "off" | "all" | "one";

/** Where the queue came from, so the UI can jump back to that list. */
export interface PlayContext {
  section: string;
  scope: unknown;
  search: string;
  localOnly: boolean;
}

export interface ProgressSnapshot {
  position: number;
  duration: number;
  loading: boolean;
}

export interface PlayerSnapshot {
  queue: Track[];
  /** Play order as indices into `queue` (identity order unless shuffled). */
  order: number[];
  /** Position in `order`; -1 when nothing is loaded. */
  cursor: number;
  current: Track | null;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  /** Smart Shuffle: shuffled, with similar songs mixed in. */
  smart: boolean;
  repeat: Repeat;
  error: string;
  /** Briefly: a song that wouldn't play was skipped, and why. */
  skipNote: string;
  queueOpen: boolean;
  /** The lyrics page is showing over the song list. */
  lyricsOpen: boolean;
  /** Which tab of the side panel is showing. */
  panelTab: "queue" | "recent" | "like";
  /** Radio: keep adding songs like the current one as the queue runs out. */
  radio: boolean;
  /** Setting: when a list runs out, carry on with similar songs. */
  keepGoing: boolean;
  context: PlayContext | null;
  /** Bumped when the user asks to see the list the queue came from. */
  revealNonce: number;
}

type Listener = () => void;

const SAVE_DEBOUNCE_MS = 1500;
const NOW_PLAYING_EVERY_MS = 30_000;
/** Songs skipped in a row because they wouldn't play, before stopping. */
const MAX_SKIPS = 3;
const SKIP_NOTE_MS = 8000;

function newId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

/** Songs kept queued after the playing one, by radio and "keep going". */
const RADIO_AHEAD = 10;

/** Smart Shuffle mixes one similar song into every MIX_EVERY of the list's
 *  own, MIX_SPAN songs ahead at a time. Each lookup is a search on YouTube
 *  Music by the server, so there's at most one per MIX_GAP_MS for a list
 *  (also after a failed one); songs left over from the last fill in. */
const MIX_EVERY = 4;
const MIX_SPAN = 20;
const MIX_GAP_MS = 5 * 60_000;
/** The least time between lookups when going from one list to another. */
const MIX_LIST_GAP_MS = 30_000;

const KEEP_GOING_KEY = "downtify.keepGoing";
const loadKeepGoing = () => localStorage.getItem(KEEP_GOING_KEY) !== "0";

function shuffled(list: number[]): number[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function shuffledOrder(n: number, first: number): number[] {
  const rest: number[] = [];
  for (let i = 0; i < n; i++) if (i !== first) rest.push(i);
  return first >= 0 ? [first, ...shuffled(rest)] : shuffled(rest);
}

/** Songs the user picked, without the mark for automatically added ones. */
const picked = (tracks: Track[]) => (tracks.some((t) => t.auto) ? tracks.map((t) => (t.auto ? { ...t, auto: undefined } : t)) : tracks);

/** Recent answers, so starting the same list again doesn't ask again. */
const similarCache = new Map<string, { at: number; songs: Awaited<ReturnType<typeof similarTo>> }>();
const SIMILAR_CACHE_MS = 60 * 60_000;

/** Songs like this one, as the library copy where there is one. */
async function similarSongs(t: Track): Promise<Track[]> {
  const idx = await libraryIndex();
  let hit = similarCache.get(t.id);
  if (!hit || Date.now() - hit.at > SIMILAR_CACHE_MS) {
    hit = { at: Date.now(), songs: await similarTo(t.artist, t.title, 20) };
    similarCache.delete(t.id);
    similarCache.set(t.id, hit);
    if (similarCache.size > 100) similarCache.delete(similarCache.keys().next().value!);
  }
  return hit.songs.map((s) => toTrack(s, idx));
}

/** The queue as saved between launches: an id for a library song, the
 *  whole record for an online one (it isn't in the library to look up). */
interface SavedState extends Partial<Omit<PlayerSnapshot, "queue">> {
  tracks?: (string | Track)[];
  /** Which entries of `tracks` the player added: after the list, and
   *  mixed in by Smart Shuffle. */
  similar?: number[];
  mixed?: number[];
  /** Up to 0.6.3: full records, first 5000 only. */
  queue?: Track[];
}

/** The saved queue with its songs looked up. Songs that are gone are left
 *  out, and the order and playing spot adjusted to match. */
async function loadSavedQueue(s: SavedState) {
  const saved: (string | Track)[] = Array.isArray(s.tracks) ? s.tracks : Array.isArray(s.queue) ? s.queue : [];
  const ids = [...new Set(saved.filter((t): t is string => typeof t === "string"))];
  const byId = new Map((ids.length ? await api.tracksByIds(ids) : []).map((t) => [t.id, t]));
  const similar = new Set(Array.isArray(s.similar) ? s.similar : []);
  const mixed = new Set(Array.isArray(s.mixed) ? s.mixed : []);
  const queue: Track[] = [];
  const newIndex = saved.map((entry, i) => {
    const t = typeof entry === "string" ? byId.get(entry) : entry;
    return t ? queue.push({ ...t, auto: similar.has(i) ? "tail" : mixed.has(i) ? "mix" : undefined }) - 1 : -1;
  });
  const savedOrder = Array.isArray(s.order) ? s.order : saved.map((_, i) => i);
  const savedCursor = typeof s.cursor === "number" ? s.cursor : -1;
  const order: number[] = [];
  let cursor = -1;
  let sameSong = false;
  savedOrder.forEach((i, pos) => {
    const at = newIndex[i] ?? -1;
    if (pos === savedCursor) {
      cursor = order.length; // its place, or the next song's if it's gone
      sameSong = at >= 0;
    }
    if (at >= 0) order.push(at);
  });
  // Not a usable order: play in list order, staying on the same song.
  if (order.length !== queue.length || new Set(order).size !== order.length) {
    const song = order[cursor] ?? -1;
    return { queue, order: queue.map((_, i) => i), cursor: song, sameSong };
  }
  if (cursor >= order.length) cursor = order.length - 1;
  return { queue, order, cursor, sameSong };
}

class PlayerStore {
  private audio = new Audio();
  private listeners = new Set<Listener>();
  private progressListeners = new Set<Listener>();
  private progress: ProgressSnapshot = { position: 0, duration: 0, loading: false };
  private snap: PlayerSnapshot = {
    queue: [],
    order: [],
    cursor: -1,
    current: null,
    playing: false,
    loading: false,
    position: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    shuffle: false,
    smart: false,
    repeat: "off",
    error: "",
    skipNote: "",
    queueOpen: false,
    lyricsOpen: false,
    panelTab: "queue",
    radio: false,
    keepGoing: loadKeepGoing(),
    context: null,
    revealNonce: 0,
  };
  private streamCache = new Map<string, { url: string; expires_at: number }>();
  private playId = "";
  private listenReported = false;
  private saveTimer: number | undefined;
  private nowPlayingTimer: number | undefined;
  private loadToken = 0;
  private restored = false;
  /** The saved queue is being read: don't save over it. */
  private restoring = false;
  /** Reading it failed: keep what's saved until a list is started. */
  private restoreFailed = false;
  /** A list was started in this run, so the saved queue is out of date. */
  private started = false;
  /** Position to apply once metadata for a restored track arrives. */
  private pendingSeek: number | null = null;
  /** The audio element holds the current song and hasn't failed. */
  private ready = false;
  /** When the loaded streaming link stops working (unix seconds; 0 = never). */
  private linkExpires = 0;
  /** A failed song gets one fresh start by itself per press of play. */
  private retried = false;
  /** The user chose this very song: if it won't play, say so and stay on it. */
  private picked = false;
  /** Songs skipped in a row because they wouldn't play. */
  private skips = 0;
  private skipNoteTimer: number | undefined;

  private unlistenKeys: Promise<() => void> | null = null;

  /** Stop this player for good (used when the dev server swaps the module). */
  dispose() {
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.unlistenKeys?.then((u) => u()).catch(() => {});
    this.listeners.clear();
    this.progressListeners.clear();
    window.clearInterval(this.nowPlayingTimer);
  }

  constructor() {
    const a = this.audio;
    a.preload = "auto";
    a.addEventListener("timeupdate", () => this.set({ position: a.currentTime }));
    a.addEventListener("durationchange", () => this.set({ duration: isFinite(a.duration) ? a.duration : 0 }));
    a.addEventListener("loadedmetadata", () => {
      if (this.pendingSeek != null) {
        a.currentTime = this.pendingSeek;
        this.pendingSeek = null;
      }
    });
    a.addEventListener("play", () => {
      this.set({ playing: true, error: "" });
      this.prefetchNext();
      this.topUp();
      this.sprinkle();
      this.pushNowPlaying("playing");
      this.startNowPlayingTimer();
    });
    a.addEventListener("pause", () => {
      this.set({ playing: false });
      if (!a.ended) this.pushNowPlaying("paused");
      this.stopNowPlayingTimer();
      this.scheduleSave();
    });
    a.addEventListener("waiting", () => this.set({ loading: true }));
    a.addEventListener("canplay", () => {
      this.skips = 0;
      this.set({ loading: false });
    });
    a.addEventListener("ended", () => this.onEnded());
    a.addEventListener("error", () => {
      // A failure of the previous song while the next one is being looked up.
      if (!this.ready) return;
      this.ready = false;
      const { current } = this.snap;
      if (current) this.streamCache.delete(current.id);
      // A preview link runs out too.
      if (current?.online && !current.online.video_id) current.online.preview = undefined;
      // Streaming links run out and connections drop, so get a new link and
      // carry on. While paused, stay quiet: play() loads it again.
      if (!this.snap.playing) {
        this.set({ loading: false });
        return;
      }
      if (!this.retried) {
        this.retried = true;
        this.reload();
        return;
      }
      this.giveUp(a.error?.code === 4 ? "Can't play this track (unsupported or unreachable)" : "Playback error");
    });
    a.addEventListener("timeupdate", () => this.maybeReportListen());

    this.unlistenKeys = listen<string>("media-key", (e) => {
      switch (e.payload) {
        case "play":
          this.play();
          break;
        case "toggle":
          this.toggle();
          break;
        case "pause":
          this.pause();
          break;
        case "next":
          this.next();
          break;
        case "previous":
          this.previous();
          break;
        case "stop":
          this.pause();
          break;
      }
    });

    window.addEventListener("beforeunload", () => this.saveNow());
  }

  // ── React plumbing ──────────────────────────────────────────────────

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.snap;
  subscribeProgress = (l: Listener): (() => void) => {
    this.progressListeners.add(l);
    return () => {
      this.progressListeners.delete(l);
    };
  };
  getProgress = () => this.progress;

  /** Position, duration and loading tick several times a second; they go to
   *  progress subscribers only, so lists keyed on the main snapshot stay still. */
  private set(patch: Partial<PlayerSnapshot>) {
    const { position, duration, loading, ...rest } = patch;
    let progressChanged = false;
    if (position !== undefined || duration !== undefined || loading !== undefined) {
      this.progress = {
        position: position ?? this.progress.position,
        duration: duration ?? this.progress.duration,
        loading: loading ?? this.progress.loading,
      };
      progressChanged = true;
    }
    if (Object.keys(rest).length) {
      this.snap = { ...this.snap, ...rest };
      for (const l of this.listeners) l();
    }
    if (progressChanged) for (const l of this.progressListeners) l();
  }

  // ── Restore / persist ───────────────────────────────────────────────

  async restore() {
    if (this.restored) return;
    this.restored = true;
    this.restoring = true;
    try {
      const s = (await playerApi.getPlayerState()) as SavedState | null;
      if (!s || !(Array.isArray(s.tracks) || Array.isArray(s.queue))) {
        this.audio.volume = this.snap.volume;
        return;
      }
      const volume = typeof s.volume === "number" ? Math.min(1, Math.max(0, s.volume)) : 0.8;
      this.audio.volume = volume;
      this.set({ volume });
      const { queue, order, cursor, sameSong } = await loadSavedQueue(s);
      const position = sameSong && typeof s.position === "number" ? s.position : 0;
      if (this.started) {
        // A song was started meanwhile: keep its list, take the settings.
        this.set({ repeat: s.repeat === "all" || s.repeat === "one" ? s.repeat : "off" });
        if (s.shuffle && !this.snap.shuffle) this.setShuffle(s.smart ? "smart" : "on");
        return;
      }
      this.set({
        queue,
        order,
        cursor,
        shuffle: !!s.shuffle,
        smart: !!s.shuffle && !!s.smart,
        repeat: s.repeat === "all" || s.repeat === "one" ? s.repeat : "off",
        current: cursor >= 0 ? queue[order[cursor]] : null,
        position,
        context: (s.context as PlayContext | null) ?? null,
      });
      if (cursor >= 0) {
        // Show the track without starting it. A local file is loaded so
        // seeking works at once; a streamed one waits for play, so an
        // offline launch never shows a network error unasked.
        this.pendingSeek = position || null;
        const cur = queue[order[cursor]];
        this.set({ duration: cur?.duration ?? 0, position: this.pendingSeek ?? 0 });
        if (cur?.local_path) await this.loadCurrent(false);
      }
    } catch {
      this.restoreFailed = true;
    } finally {
      this.restoring = false;
      if (this.started) this.scheduleSave();
    }
  }

  private scheduleSave() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.saveNow(), SAVE_DEBOUNCE_MS);
  }

  private saveNow() {
    if (this.restoring || (this.restoreFailed && !this.started)) return;
    const s = this.snap;
    playerApi
      .setPlayerState({
        tracks: s.queue.map((t) => (t.online ? t : t.id)),
        similar: s.queue.flatMap((t, i) => (t.auto === "tail" ? [i] : [])),
        mixed: s.queue.flatMap((t, i) => (t.auto === "mix" ? [i] : [])),
        order: s.order,
        cursor: s.cursor,
        position: this.resumePosition(),
        volume: s.volume,
        shuffle: s.shuffle,
        smart: s.smart,
        repeat: s.repeat,
        context: s.context,
      })
      .catch(() => {});
  }

  // ── Source resolution ───────────────────────────────────────────────

  private async sourceFor(track: Track): Promise<string> {
    if (track.online) return onlineSource(track);
    if (track.local_path) return localTrackUrl(track.id);
    const cached = this.streamCache.get(track.id);
    const nowSec = Date.now() / 1000;
    if (cached && cached.expires_at > nowSec) return cached.url;
    const s = await playerApi.streamUrl(track.id);
    this.streamCache.set(track.id, s);
    return s.url;
  }

  /** Video ids already sent for prefetch this session. */
  private prefetched = new Set<string>();

  /** If the next song is one the server streams from YouTube, have the
   *  server fetch it now so it starts without a wait. */
  private prefetchNext() {
    const { order, cursor, queue } = this.snap;
    const next = cursor + 1 < order.length ? queue[order[cursor + 1]] : undefined;
    const vid = next?.online?.video_id;
    if (!vid || this.prefetched.has(vid)) return;
    this.prefetched.add(vid);
    prefetchStream(vid).catch(() => this.prefetched.delete(vid));
  }

  /** Where the current song should carry on from: 0 if it had finished. */
  private resumePosition(): number {
    const { position } = this.progress;
    const duration = this.progress.duration || this.snap.current?.duration || 0;
    const finished = this.audio.ended || (duration > 0 && position >= duration - 1);
    return finished ? 0 : Math.max(0, position);
  }

  /** Load the current song again and play it from where it was (from the
   *  start if it had finished). */
  private reload() {
    this.pendingSeek = this.resumePosition() || null;
    this.loadCurrent(true, this.pendingSeek != null && !!this.playId);
  }

  /** `resume`: carrying on with a play already counted, not a new one. */
  private async loadCurrent(autoplay: boolean, resume = false) {
    const track = this.snap.current;
    if (!track) return;
    if (track.auto) this.skipIds.add(track.id);
    this.ready = false;
    // Once a song plays, the server may later drop it from its cache:
    // allow asking for it again next time it comes up.
    if (track.online?.video_id) this.prefetched.delete(track.online.video_id);

    const token = ++this.loadToken;
    this.set({ loading: true, error: "", position: this.pendingSeek ?? 0, duration: track.duration || 0 });
    if (!resume || !this.playId) {
      this.playId = newId();
      this.listenReported = false;
    }
    let src: string;
    try {
      src = await this.sourceFor(track);
    } catch (e) {
      if (token !== this.loadToken) return;
      this.audio.pause(); // the previous song may still be playing
      this.set({ loading: false, playing: false, error: track.local_path ? String(e) : `Not downloaded and the server is unreachable` });
      return;
    }
    if (token !== this.loadToken) return;
    this.linkExpires = !track.online && !track.local_path ? (this.streamCache.get(track.id)?.expires_at ?? 0) : 0;
    this.audio.src = src;
    this.ready = true;
    this.audio.load();
    this.pushSmtc(autoplay ? "playing" : "paused");
    if (autoplay) {
      if (!track.online && !resume) homeApi.recordPlay(track.id).catch(() => {});
      if (!track.local_path && !track.online) {
        api.getSettings()
          .then((s) => {
            if (s.keep_played) invoke("download_tracks", { trackIds: [track.id] }).catch(() => {});
          })
          .catch(() => {});
      }
      this.audio.play().catch(() => {});
    } else {
      this.set({ loading: false });
    }
    this.scheduleSave();
  }

  /** The current song won't play. If it came up by itself, go on with the
   *  next one, up to MAX_SKIPS in a row; otherwise stop and say why. */
  private async giveUp(error: string) {
    const track = this.snap.current;
    const token = this.loadToken;
    const vid = track?.online?.video_id;
    const reason = vid ? await playerApi.onlineError(vid).catch(() => null) : null;
    // Another song was started meanwhile.
    if (!track || token !== this.loadToken) return;
    if (reason) error = `Couldn't stream this song: ${reason}`;
    const { cursor, order, repeat, playing } = this.snap;
    const next = cursor + 1 < order.length ? cursor + 1 : repeat === "all" ? 0 : -1;
    if (playing && !this.picked && repeat !== "one" && next >= 0 && next !== cursor && this.skips < MAX_SKIPS) {
      this.skips++;
      this.set({ skipNote: `Skipped "${track.title}". ${error}` });
      window.clearTimeout(this.skipNoteTimer);
      this.skipNoteTimer = window.setTimeout(() => this.set({ skipNote: "" }), SKIP_NOTE_MS);
      this.goTo(next, true);
      return;
    }
    if (this.skips >= MAX_SKIPS) error = `Stopped: ${this.skips + 1} songs in a row wouldn't play. ${error}`;
    this.skips = 0;
    this.set({ loading: false, playing: false, error, skipNote: "" });
  }

  // ── Controls ────────────────────────────────────────────────────────

  /** Play `tracks[startIndex]` and make `tracks` the queue. */
  playList(tracks: Track[], startIndex: number, context: PlayContext | null = null) {
    if (tracks.length === 0) return;
    this.started = true;
    const start = Math.max(0, Math.min(startIndex, tracks.length - 1));
    const order = this.snap.shuffle ? shuffledOrder(tracks.length, start) : tracks.map((_, i) => i);
    const cursor = order.indexOf(start);
    this.pendingSeek = null;
    this.retried = false;
    this.picked = true;
    this.skips = 0;
    const queue = picked(tracks);
    this.set({ queue, order, cursor, current: queue[start], context, radio: false });
    this.resetTopUp(context ? JSON.stringify(context) : "");
    this.loadCurrent(true);
  }

  /**
   * Make `tracks` (the playing song first) the queue and keep it going:
   * whenever fewer than RADIO_AHEAD songs are left, more like the queue's
   * songs are added. The playing song carries on; it isn't restarted.
   */
  startRadio(tracks: Track[]) {
    if (tracks.length === 0) return;
    tracks = picked(tracks);
    const { current } = this.snap;
    const context: PlayContext = { section: "home", scope: {}, search: "radio", localOnly: false };
    if (current && tracks[0].id === current.id) {
      const queue = [...picked([current]), ...tracks.slice(1)];
      const order = this.snap.shuffle ? shuffledOrder(queue.length, 0) : queue.map((_, i) => i);
      this.set({ queue, order, cursor: 0, current, context, radio: true });
      this.scheduleSave();
    } else {
      this.playList(tracks, 0, context);
      this.set({ radio: true });
    }
    this.resetTopUp();
    this.topUp();
  }

  /** No more songs are added, by radio or after it. */
  stopRadio() {
    this.resetTopUp();
    this.noMore = true;
    this.mixStopped = true;
    this.set({ radio: false });
  }

  // ── Adding similar songs when the queue runs low ────────────────────

  private topUpBusy = false;
  /** Songs already used to find more, so each top-up asks about a new one. */
  private topUpSeeds: string[] = [];
  private topUpEmpty = 0;
  /** Changes with each new queue, so a late answer isn't added to it. */
  private topUpRun = 0;
  /** Radio was stopped: leave this queue alone. */
  private noMore = false;
  /** The last song ended while more were being looked up: play them when
   *  they arrive. */
  private waitingForMore = false;

  /** Songs not to add (again) to this list: taken out by the user, played
   *  already, or saved to the library under another id. */
  private skipIds = new Set<string>();

  /** For a new queue. `list` names where it came from; starting the same
   *  list again keeps Smart Shuffle's last lookup and its time limit. */
  private resetTopUp(list = "") {
    this.topUpRun++;
    this.topUpBusy = false;
    this.topUpSeeds = [];
    this.topUpEmpty = 0;
    this.noMore = false;
    this.waitingForMore = false;
    this.mixStopped = false;
    if (list && list === this.mixList) return;
    this.mixList = list;
    this.mixRun++;
    this.mixBusy = false;
    this.mixPool = [];
    this.mixAsked = 0;
    this.mixSeeds = [];
    this.skipIds.clear();
  }

  /** Radio always adds more. Any other list does once it runs out, unless
   *  it's set to repeat or only shows songs on this PC. */
  private wantsMore(): boolean {
    const { radio, keepGoing, repeat, context } = this.snap;
    return radio || (keepGoing && !this.noMore && repeat === "off" && !context?.localOnly);
  }

  setKeepGoing(on: boolean) {
    try {
      localStorage.setItem(KEEP_GOING_KEY, on ? "1" : "0");
    } catch {
      /* fine */
    }
    this.set({ keepGoing: on });
    this.settleTopUp();
  }

  /** After a change to what wantsMore() looks at: take the similar songs
   *  still to come out of the queue, or start adding them. */
  private settleTopUp() {
    if (this.wantsMore()) {
      if (this.snap.playing) this.topUp();
      return;
    }
    this.dropUpcoming("tail");
  }

  private topUp() {
    const { cursor, order, current } = this.snap;
    if (this.topUpBusy || !current || !this.wantsMore()) return;
    if (order.length - 1 - cursor >= RADIO_AHEAD) return;
    // Ask about the newest queued song not asked about yet, so the radio
    // drifts along instead of repeating the same handful.
    const q = this.snap.queue;
    const seed = [...order].reverse().map((i) => q[i]).find((t) => t && !this.topUpSeeds.includes(t.id)) ?? current;
    this.topUpSeeds.push(seed.id);
    this.topUpBusy = true;
    const run = this.topUpRun;
    similarSongs(seed)
      .then((more) => {
        // Another list was started, or adding was turned off, meanwhile.
        if (run !== this.topUpRun || !this.wantsMore()) return -1;
        const have = new Set([...this.snap.queue.map((t) => t.id), ...this.skipIds]);
        const auto = this.snap.radio ? undefined : ("tail" as const);
        const fresh = more
          .filter((t) => !have.has(t.id) && have.add(t.id))
          .slice(0, RADIO_AHEAD)
          .map((t) => (auto ? { ...t, auto } : t));
        if (fresh.length) {
          const base = this.snap.queue.length;
          this.set({ queue: [...this.snap.queue, ...fresh], order: [...this.snap.order, ...fresh.map((_, i) => base + i)] });
          this.scheduleSave();
          if (this.waitingForMore) this.goTo(this.snap.cursor + 1, true);
          else if (this.snap.playing) this.prefetchNext();
        }
        return fresh.length;
      })
      .catch(() => -1)
      .then((added) => {
        if (run !== this.topUpRun) return;
        this.topUpBusy = false;
        // Nothing new from that song: try the next one, three times at most
        // in a row; the next song change tries again anyway.
        this.topUpEmpty = added === 0 ? this.topUpEmpty + 1 : 0;
        if (added === 0 && this.topUpEmpty < 3) this.topUp();
        else if (added <= 0) this.waitingForMore = false;
      });
  }

  // ── Smart Shuffle: similar songs mixed into the list ────────────────

  private mixBusy = false;
  /** Songs from the last lookup. */
  private mixPool: Track[] = [];
  /** When the last lookup for this list was made. */
  private mixAsked = 0;
  private mixSeeds: string[] = [];
  /** The list these belong to; `mixRun` changes with it. */
  private mixList = "";
  private mixRun = 0;
  /** When the last lookup for any list was made. */
  private mixLast = 0;
  private mixTimer: number | undefined;
  /** Radio was stopped: mix nothing in until Smart Shuffle is picked again. */
  private mixStopped = false;

  /** Where the next similar songs go, as positions in the play order: one
   *  at a random spot in every few songs after the last one mixed in. None
   *  while there's still one a good way ahead. */
  private mixSpots(): number[] {
    const { queue, order, cursor } = this.snap;
    let from = cursor + 1;
    // One dragged far down the list doesn't count.
    for (let pos = Math.min(order.length - 1, cursor + 2 * MIX_SPAN); pos > cursor; pos--) {
      if (queue[order[pos]]?.auto !== "mix") continue;
      from = pos + 1;
      break;
    }
    if (from - cursor - 1 > MIX_EVERY) return [];
    const tail = order.findIndex((i, pos) => pos >= from && queue[i]?.auto === "tail");
    const end = Math.min(tail >= 0 ? tail : order.length, from + MIX_SPAN);
    const spots: number[] = [];
    for (let at = from; at < end; at += MIX_EVERY) {
      const len = Math.min(MIX_EVERY, end - at);
      if (len < 3) break;
      spots.push(at + 1 + Math.floor(Math.random() * (len - 1)));
    }
    return spots;
  }

  private mixes(): boolean {
    const { shuffle, smart, radio, current, context } = this.snap;
    return shuffle && smart && !radio && !this.mixStopped && !!current && !context?.localOnly;
  }

  /** Keep similar songs mixed in a little way ahead, if Smart Shuffle is on. */
  private sprinkle() {
    if (!this.mixes() || this.mixBusy || this.mixSpots().length === 0) return;
    if (Date.now() - this.mixAsked < MIX_GAP_MS) {
      this.mixIn();
      return;
    }
    const wait = this.mixLast + MIX_LIST_GAP_MS - Date.now();
    if (wait > 0) {
      window.clearTimeout(this.mixTimer);
      this.mixTimer = window.setTimeout(() => this.sprinkle(), wait);
      return;
    }
    // Songs like one of the list's own that's coming up, a new one each time.
    const { queue, order, cursor } = this.snap;
    const own = order.slice(Math.max(cursor, 0), cursor + 1 + MIX_SPAN).map((i) => queue[i]).filter((t) => t && !t.auto);
    const unused = own.filter((t) => !this.mixSeeds.includes(t.id));
    const from = unused.length ? unused : own;
    const seed = from[Math.floor(Math.random() * from.length)];
    if (!seed) return;
    this.mixSeeds.push(seed.id);
    this.mixAsked = this.mixLast = Date.now();
    this.mixBusy = true;
    const run = this.mixRun;
    similarSongs(seed)
      .then((songs) => {
        if (run !== this.mixRun) return;
        this.mixPool = songs;
        this.mixIn();
      })
      .catch(() => {})
      .then(() => {
        if (run === this.mixRun) this.mixBusy = false;
      });
  }

  private mixIn() {
    if (!this.mixes()) return;
    const spots = this.mixSpots();
    const have = new Set([...this.snap.queue.map((t) => t.id), ...this.skipIds]);
    const fresh = this.mixPool.filter((t) => !have.has(t.id) && have.add(t.id)).slice(0, spots.length);
    if (fresh.length === 0) return;
    const base = this.snap.queue.length;
    const order = [...this.snap.order];
    for (let k = fresh.length - 1; k >= 0; k--) order.splice(spots[k], 0, base + k);
    this.set({ queue: [...this.snap.queue, ...fresh.map((t) => ({ ...t, auto: "mix" as const }))], order });
    this.scheduleSave();
    if (this.snap.playing) this.prefetchNext();
  }

  /** Open the side panel on a tab. */
  openPanel(tab: "queue" | "recent" | "like") {
    this.set({ queueOpen: true, panelTab: tab });
  }

  setPanelTab(tab: "queue" | "recent" | "like") {
    this.set({ panelTab: tab });
  }

  /** Ask the library to show the list the queue came from. */
  reveal() {
    this.set({ revealNonce: this.snap.revealNonce + 1 });
  }

  play() {
    this.waitingForMore = false;
    if (!this.snap.current) {
      if (this.snap.queue.length) this.goTo(0, true);
      return;
    }
    this.retried = false;
    const expired = this.linkExpires > 0 && Date.now() / 1000 >= this.linkExpires;
    if (!this.ready || this.audio.error || expired) {
      this.picked = true;
      this.skips = 0;
      this.reload();
      return;
    }
    this.audio.play().catch(() => {});
  }

  pause() {
    this.waitingForMore = false;
    this.audio.pause();
  }

  toggle() {
    if (this.snap.playing) this.pause();
    else this.play();
  }

  /** `picked`: the user chose this song, it didn't just come up. */
  private goTo(cursor: number, autoplay: boolean, picked = false) {
    const { queue, order } = this.snap;
    if (cursor < 0 || cursor >= order.length) return;
    this.pendingSeek = null;
    this.retried = false;
    this.picked = picked;
    if (picked) this.skips = 0;
    this.waitingForMore = false;
    this.set({ cursor, current: queue[order[cursor]], position: 0 });
    this.loadCurrent(autoplay);
    this.topUp();
    this.sprinkle();
  }

  next() {
    const { cursor, order, repeat } = this.snap;
    if (cursor + 1 < order.length) this.goTo(cursor + 1, true);
    else if (repeat === "all" && order.length) this.goTo(0, true);
    else {
      this.pause();
      this.seek(0);
      this.waitForMore();
    }
  }

  previous() {
    if (this.here() > 3 || this.snap.cursor <= 0) {
      this.seek(0);
      return;
    }
    this.goTo(this.snap.cursor - 1, true, true);
  }

  /** Put tracks right after the current song. */
  playNext(tracks: Track[]) {
    if (tracks.length === 0) return;
    if (this.snap.queue.length === 0) {
      this.playList(tracks, 0);
      return;
    }
    const { queue, order, cursor } = this.snap;
    const base = queue.length;
    const newQueue = [...queue, ...picked(tracks)];
    const inserted = tracks.map((_, i) => base + i);
    const at = cursor + 1;
    const newOrder = [...order.slice(0, at), ...inserted, ...order.slice(at)];
    this.set({ queue: newQueue, order: newOrder });
    this.scheduleSave();
  }

  /** Add tracks to the end of the queue, ahead of the similar songs the
   *  player added itself. */
  addToQueue(tracks: Track[]) {
    if (tracks.length === 0) return;
    if (this.snap.queue.length === 0) {
      this.playList(tracks, 0);
      return;
    }
    const { queue, order, cursor } = this.snap;
    const base = queue.length;
    const auto = order.findIndex((i, pos) => pos > cursor && queue[i]?.auto === "tail");
    const at = auto >= 0 ? auto : order.length;
    this.set({ queue: [...queue, ...picked(tracks)], order: [...order.slice(0, at), ...tracks.map((_, i) => base + i), ...order.slice(at)] });
    this.scheduleSave();
  }

  /** Remove one entry (index into `queue`). Removing the current song skips it. */
  removeFromQueue(index: number) {
    const { queue, order, cursor } = this.snap;
    if (index < 0 || index >= queue.length) return;
    const wasCurrent = cursor >= 0 && order[cursor] === index;
    this.skipIds.add(queue[index].id);
    const newQueue = queue.filter((_, i) => i !== index);
    const remap = (i: number) => (i > index ? i - 1 : i);
    const newOrder = order.filter((i) => i !== index).map(remap);
    let newCursor = cursor;
    if (wasCurrent) {
      this.pendingSeek = null; // it was for the song that's going
      this.retried = false;
      newCursor = Math.min(cursor, newOrder.length - 1);
      this.set({ queue: newQueue, order: newOrder, cursor: newCursor, current: newCursor >= 0 ? newQueue[newOrder[newCursor]] : null });
      if (newCursor >= 0) this.loadCurrent(this.snap.playing);
      else {
        this.audio.pause();
        this.ready = false;
        this.loadToken++; // drop a link still being looked up
        this.set({ position: 0, duration: 0, loading: false });
        this.audio.removeAttribute("src");
        this.pushSmtc("stopped");
      }
    } else {
      const pos = order.indexOf(index);
      if (pos >= 0 && pos < cursor) newCursor = cursor - 1;
      this.set({ queue: newQueue, order: newOrder, cursor: newCursor });
    }
    this.scheduleSave();
  }

  /** Reorder within the play order: move the entry at order position `from` to `to`. */
  moveInOrder(from: number, to: number) {
    const { queue, order, cursor } = this.snap;
    if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return;
    const newOrder = [...order];
    const [item] = newOrder.splice(from, 1);
    newOrder.splice(to, 0, item);
    let newCursor = cursor;
    if (cursor === from) newCursor = to;
    else if (from < cursor && to >= cursor) newCursor = cursor - 1;
    else if (from > cursor && to <= cursor) newCursor = cursor + 1;
    // A similar song dragged up among the list's own is now one of them.
    const below = newOrder[to + 1];
    if (queue[item]?.auto === "tail" && below !== undefined && queue[below]?.auto !== "tail") {
      this.set({ queue: queue.map((t, i) => (i === item ? { ...t, auto: undefined } : t)) });
    }
    this.set({ order: newOrder, cursor: newCursor });
    this.scheduleSave();
  }

  /** Shuffle-play a list from a random start. */
  shufflePlay(tracks: Track[], context: PlayContext | null = null) {
    if (tracks.length === 0) return;
    if (!this.snap.shuffle) this.set({ shuffle: true });
    this.playList(tracks, Math.floor(Math.random() * tracks.length), context);
    this.picked = false; // a random song, not a chosen one
  }

  /** Jump to a queue entry (index into `queue`, not `order`). */
  playQueueIndex(index: number) {
    const cursor = this.snap.order.indexOf(index);
    if (cursor >= 0) this.goTo(cursor, true, true);
  }

  private onEnded() {
    const { cursor, order, repeat } = this.snap;
    if (repeat === "one") {
      this.audio.currentTime = 0;
      this.audio.play().catch(() => {});
      return;
    }
    if (cursor + 1 < order.length) this.goTo(cursor + 1, true);
    else if (repeat === "all" && order.length) this.goTo(0, true);
    else {
      this.set({ playing: false });
      this.pushNowPlaying("stopped");
      this.pushSmtc("paused");
      this.waitForMore();
    }
  }

  /** At the end of the queue: carry on once similar songs arrive. */
  private waitForMore() {
    if (!this.wantsMore()) return;
    this.topUp();
    this.waitingForMore = this.topUpBusy;
  }

  /** Where the current song is, also while it isn't loaded. */
  private here(): number {
    return this.loaded() ? this.audio.currentTime : this.progress.position;
  }

  private loaded(): boolean {
    return this.ready && this.audio.readyState > 0;
  }

  seek(seconds: number) {
    const d = this.progress.duration || this.audio.duration || 0;
    const t = Math.max(0, Math.min(seconds, d || seconds));
    if (this.loaded()) this.audio.currentTime = t;
    else this.pendingSeek = t; // applied once it's loaded
    this.set({ position: t });
    this.scheduleSave();
  }

  seekBy(delta: number) {
    this.seek(this.here() + delta);
  }

  setVolume(v: number) {
    const vol = Math.max(0, Math.min(1, v));
    this.audio.volume = vol;
    this.audio.muted = false;
    this.set({ volume: vol, muted: false });
    this.scheduleSave();
  }

  toggleMute() {
    this.audio.muted = !this.audio.muted;
    this.set({ muted: this.audio.muted });
  }

  /** The shuffle button: off, shuffle, Smart Shuffle. */
  cycleShuffle() {
    const { shuffle, smart } = this.snap;
    this.setShuffle(!shuffle ? "on" : !smart ? "smart" : "off");
  }

  setShuffle(mode: "off" | "on" | "smart") {
    const shuffle = mode !== "off";
    if (shuffle !== this.snap.shuffle) this.reorder(shuffle);
    else if (mode !== "smart") this.dropUpcoming("mix");
    this.set({ shuffle, smart: mode === "smart" });
    if (mode === "smart") this.mixStopped = false;
    this.scheduleSave();
    if (this.snap.playing) this.topUp();
    this.sprinkle();
  }

  /** Shuffle the queue, or put it back in list order. Songs Smart Shuffle
   *  mixed in are taken out, and the ones added after the list stay last. */
  private reorder(shuffle: boolean) {
    const { queue, order, cursor } = this.snap;
    const now = cursor >= 0 ? order[cursor] : -1;
    if (queue[now]?.auto === "tail") {
      // The list itself has played: only what's still to come changes.
      const rest = order.slice(cursor + 1);
      const mixed = shuffle ? shuffled(rest) : rest.sort((a, b) => a - b);
      const own = mixed.filter((i) => !queue[i].auto);
      this.setOrder([...order.slice(0, cursor + 1), ...own, ...mixed.filter((i) => queue[i].auto)], cursor);
      return;
    }
    const all = queue.map((_, i) => i);
    const own = all.filter((i) => !queue[i].auto);
    const tail = all.filter((i) => queue[i].auto === "tail");
    if (shuffle) {
      const first = now >= 0 ? [now] : [];
      this.setOrder([...first, ...shuffled(own.filter((i) => i !== now)), ...tail], first.length - 1);
      return;
    }
    if (queue[now]?.auto === "mix") {
      // Carry on in the list after the last of its own songs that played.
      const last = order.slice(0, cursor).reverse().find((i) => !queue[i].auto);
      own.splice(last === undefined ? 0 : own.indexOf(last) + 1, 0, now);
    }
    this.setOrder([...own, ...tail], now >= 0 ? own.indexOf(now) : -1);
  }

  /** Set the play order; songs no longer in it leave the queue. */
  private setOrder(order: number[], cursor: number) {
    const { queue } = this.snap;
    const keep = new Set(order);
    if (keep.size === queue.length) {
      this.set({ order, cursor });
      return;
    }
    const newIndex = new Map<number, number>();
    const kept = queue.filter((_, i) => keep.has(i) && newIndex.set(i, newIndex.size));
    this.set({ queue: kept, order: order.map((i) => newIndex.get(i)!), cursor });
  }

  /** Take similar songs of one kind that haven't played yet out of the queue. */
  private dropUpcoming(kind: "tail" | "mix") {
    const { queue, order, cursor } = this.snap;
    const left = order.filter((i, pos) => pos <= cursor || queue[i]?.auto !== kind);
    if (left.length === order.length) return;
    this.setOrder(left, cursor);
    this.scheduleSave();
  }

  setRepeat(r: Repeat) {
    this.set({ repeat: r });
    this.scheduleSave();
    this.settleTopUp();
  }

  cycleRepeat() {
    const next: Repeat = this.snap.repeat === "off" ? "all" : this.snap.repeat === "all" ? "one" : "off";
    this.setRepeat(next);
  }

  setQueueOpen(open: boolean) {
    this.set({ queueOpen: open });
  }

  setLyricsOpen(open: boolean) {
    this.set({ lyricsOpen: open });
  }

  /** Called by the UI after a like changed anywhere, to keep the queue in step. */
  applyLike(trackId: string, liked: boolean) {
    const queue = this.snap.queue.map((t) => (t.id === trackId ? { ...t, liked } : t));
    const current = this.snap.current && this.snap.current.id === trackId ? { ...this.snap.current, liked } : this.snap.current;
    this.set({ queue, current });
  }

  /**
   * An online song just arrived in the library: swap the streaming copy
   * (playing or queued) for the library one. Playback carries on.
   */
  replaceOnline(key: string, local: Track) {
    const swap = (t: Track) => {
      if (!t.online || songKey(t.title, t.artist) !== key) return t;
      this.skipIds.add(t.id);
      return t.auto ? { ...local, auto: t.auto } : local;
    };
    const queue = this.snap.queue.map(swap);
    const current = this.snap.current ? swap(this.snap.current) : this.snap.current;
    if (current === this.snap.current && queue.every((t, i) => t === this.snap.queue[i])) return;
    this.set({ queue, current });
    this.scheduleSave();
  }

  /** Called after a download finished, so the next play uses the file. */
  applyLocalPath(trackId: string, localPath: string | null) {
    const queue = this.snap.queue.map((t) => (t.id === trackId ? { ...t, local_path: localPath } : t));
    const current = this.snap.current && this.snap.current.id === trackId ? { ...this.snap.current, local_path: localPath } : this.snap.current;
    this.set({ queue, current });
  }

  // ── Server reporting ────────────────────────────────────────────────

  private maybeReportListen() {
    const t = this.snap.current;
    if (!t || this.listenReported || t.online) return;
    const d = this.audio.duration || t.duration || 0;
    if (!d) return;
    const threshold = Math.min(d / 2, 240);
    if (this.audio.currentTime >= threshold) {
      this.listenReported = true;
      playerApi.reportListen(t.id, this.playId).catch(() => {});
    }
  }

  private trackPayload() {
    const t = this.snap.current;
    return t ? { track_id: t.online ? "" : t.id, title: t.title, artist: t.artist, album: t.album, duration: Math.round(t.duration || 0) } : {};
  }

  private pushNowPlaying(state: "playing" | "paused" | "stopped") {
    playerApi.reportPlayback(state, this.trackPayload(), Math.round(this.audio.currentTime)).catch(() => {});
    if (state !== "playing") this.pushSmtc(state === "stopped" ? "stopped" : "paused");
    else this.pushSmtc("playing");
  }

  private startNowPlayingTimer() {
    this.stopNowPlayingTimer();
    this.nowPlayingTimer = window.setInterval(() => {
      if (this.snap.playing) this.pushNowPlaying("playing");
      this.scheduleSave();
    }, NOW_PLAYING_EVERY_MS);
  }

  private stopNowPlayingTimer() {
    window.clearInterval(this.nowPlayingTimer);
    this.nowPlayingTimer = undefined;
  }

  private pushSmtc(status: "playing" | "paused" | "stopped") {
    const t = this.snap.current;
    playerApi
      .nowPlaying({
        track_id: t?.id ?? "",
        title: t?.title ?? "",
        artist: t?.artist ?? "",
        album: t?.album ?? "",
        status: t ? status : "stopped",
      })
      .catch(() => {});
  }
}

export const player = new PlayerStore();

// In development a code change swaps this module in place; without this the
// old player would keep playing and answering media keys next to the new one.
if (import.meta.hot) {
  import.meta.hot.dispose(() => player.dispose());
}
