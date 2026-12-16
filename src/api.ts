import { invoke } from "@tauri-apps/api/core";

export interface Settings {
  server_url: string;
  server_id: string;
  server_name: string;
  username: string;
  device_id: string;
  device_name: string;
  music_dir: string;
  stream_quality: string;
  keep_played: boolean;
  close_to_tray: boolean;
  start_with_windows: boolean;
  mini: boolean;
  mini_pinned: boolean;
  mini_opacity: number;
  mini_opacity_mode: "window" | "background";
  mini_expanded: boolean;
  window_shadow: boolean;
  mini_shadow: boolean;
  paired: boolean;
  default_music_dir: string;
}

export interface ServerInfo {
  server_id: string;
  name: string;
  product: string;
  version: string;
  api_version: number;
  require_sign_in: boolean;
}

export interface ServerStatus {
  online: boolean;
  paired: boolean;
  detail: string;
  user: { username?: string; role?: string } | null;
}

export interface Track {
  id: string;
  file: string;
  title: string;
  artist: string;
  artists: string[];
  album: string;
  album_artist: string;
  album_id: string;
  artist_id: string;
  track_number: number;
  year: string;
  duration: number;
  codec: string;
  bitrate: number;
  size: number;
  added: number;
  has_cover: boolean;
  playlists: string[];
  local_path: string | null;
  liked: boolean;
  orphaned: boolean;
  /** Set for songs from outside the library (Discover, online search). */
  online?: { cover: string; video_id?: string; preview?: string; song: unknown };
  /** Queue entries only: a similar song the player added itself, after the
   *  list ("tail") or mixed into it by Smart Shuffle ("mix"). */
  auto?: "tail" | "mix";
}

export interface Album {
  album_id: string;
  album: string;
  album_artist: string;
  artist_id: string;
  count: number;
  local_count: number;
  cover_track_id: string;
}

export interface Artist {
  artist_id: string;
  name: string;
  count: number;
  local_count: number;
}

export interface PlaylistSummary {
  name: string;
  liked: boolean;
  manual: boolean;
  count: number;
  local_count: number;
  cover: string;
  keep_synced: boolean;
  owner: string;
  visibility: "private" | "shared" | "public";
  mine: boolean;
  followed: boolean;
  shared_with_me: boolean;
  is_new: boolean;
  shared_with: string[];
}

export interface Summary {
  tracks: number;
  local_tracks: number;
  albums: number;
  artists: number;
  playlists: number;
  cursor: number;
  last_sync: number;
}

export interface SyncResult {
  full: boolean;
  upserted: number;
  deleted: number;
  cursor: number;
  playlists: number;
  likes: number;
  summary: Summary;
}

export interface TrackFilter {
  search?: string;
  album_id?: string;
  artist_id?: string;
  playlist?: string;
  local_only?: boolean;
  limit?: number;
  offset?: number;
}

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  checkServer: (url: string) => invoke<ServerInfo>("check_server", { url }),
  pair: (url: string, code: string) => invoke<Settings>("pair", { url, code }),
  unpair: () => invoke<Settings>("unpair"),
  serverStatus: () => invoke<ServerStatus>("server_status"),
  syncLibrary: (refresh = false) => invoke<SyncResult>("sync_library", { refresh }),
  librarySummary: () => invoke<Summary>("library_summary"),
  listTracks: (filter: TrackFilter) => invoke<Track[]>("list_tracks", { filter }),
  /** The library song in a file the server named (null if not synced yet). */
  trackForFile: (file: string) => invoke<Track | null>("track_for_file", { file }),
  tracksByIds: (ids: string[]) => invoke<Track[]>("tracks_by_ids", { ids }),
  listAlbums: (artistId?: string) => invoke<Album[]>("list_albums", { artistId: artistId ?? null }),
  listArtists: () => invoke<Artist[]>("list_artists"),
  listPlaylists: () => invoke<PlaylistSummary[]>("list_playlists"),
  setMusicDir: (path: string) => invoke<Settings>("set_music_dir", { path }),
  /** Mark library songs already in the music folder as on this PC. */
  scanMusicFolder: () => invoke<ScanResult>("scan_music_folder"),
  openMusicFolder: () => invoke<void>("open_music_folder"),
};

export interface ScanResult {
  found: number;
  files: number;
  missing: number;
}

export function fmtDuration(s: number): string {
  if (!s || s < 0) return "–";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export function fmtAgo(unix: number): string {
  if (!unix) return "never";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unix));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function fmtWhen(unix: number): string {
  if (!unix) return "never";
  return new Date(unix * 1000).toLocaleString();
}

// ── Player ───────────────────────────────────────────────────────────────

export interface StreamUrl {
  url: string;
  expires_at: number;
}

export const playerApi = {
  streamUrl: (trackId: string) => invoke<StreamUrl>("stream_url", { trackId }),
  onlineError: (videoId: string) => invoke<string | null>("online_error", { videoId }),
  setLike: (trackId: string, liked: boolean) => invoke<boolean>("set_like", { trackId, liked }),
  reportListen: (trackId: string, playId: string) => invoke<void>("report_listen", { trackId, playId }),
  flushListens: () => invoke<number>("flush_listens"),
  reportPlayback: (playbackState: string, track: unknown, position: number) =>
    invoke<void>("report_playback", { playbackState, track, position }),
  getPlayerState: () => invoke<unknown>("get_player_state"),
  setPlayerState: (playerState: unknown) => invoke<void>("set_player_state", { playerState }),
  nowPlaying: (t: { track_id: string; title: string; artist: string; album: string; status: string }) =>
    invoke<void>("now_playing", { trackId: t.track_id, title: t.title, artist: t.artist, album: t.album, status: t.status }),
  setStreamQuality: (quality: string) => invoke<Settings>("set_stream_quality", { quality }),
};

/** The custom `media` scheme as WebView2 on Windows exposes it. */
const MEDIA_ORIGIN = "http://media.localhost";

export const localTrackUrl = (id: string) => `${MEDIA_ORIGIN}/track/${id}`;
export const coverUrl = (id: string, size: 150 | 300 | 600 = 300) => `${MEDIA_ORIGIN}/cover/${id}?size=${size}`;

export const homeApi = {
  recordPlay: (trackId: string) => invoke<void>("record_play", { trackId }),
  recentPlays: (limit = 20) => invoke<Track[]>("recent_plays", { limit }),
  recentAlbums: (limit = 12) => invoke<Album[]>("recent_albums", { limit }),
};

export const playlistCoverUrl = (cover: string) => `${MEDIA_ORIGIN}/playlist-cover?file=${encodeURIComponent(cover)}`;

// ── Playlist editing (browser-style session) ────────────────────────────

export interface WebStatus {
  signed_in: boolean;
  username: string;
}

export interface EditResult {
  playlists: PlaylistSummary[];
  added: number;
  removed: number;
  skipped: number;
  /** Songs left out because the playlist already has them. */
  already: string[];
}

/** One copy of a song in a playlist: its `occurrence`-th copy, from 0. */
export interface PlaylistEntry {
  id: string;
  occurrence: number;
}

export const playlistsApi = {
  webSignIn: (username: string, password: string) => invoke<WebStatus>("web_sign_in", { username, password }),
  webSignOut: () => invoke<WebStatus>("web_sign_out"),
  webStatus: () => invoke<WebStatus>("web_status"),
  refresh: () => invoke<PlaylistSummary[]>("refresh_playlists"),
  create: (name: string) => invoke<PlaylistSummary[]>("create_playlist", { name }),
  editTracks: (name: string, add: string[], remove: string[], opts: { removeEntries?: PlaylistEntry[]; allowDuplicates?: boolean } = {}) =>
    invoke<EditResult>("edit_playlist_tracks", { name, add, remove, removeEntries: opts.removeEntries ?? null, allowDuplicates: opts.allowDuplicates ?? false }),
  /** Every song as shown, repeats included, in its new order (Downtify 3.10+). */
  reorder: (name: string, ids: string[]) => invoke<PlaylistSummary[]>("reorder_playlist", { name, ids }),
  rename: (name: string, newName: string) => invoke<PlaylistSummary[]>("rename_playlist", { name, newName }),
  delete: (name: string) => invoke<PlaylistSummary[]>("delete_playlist", { name }),
};

/** Playlists you made in the Library can be edited; imported ones, Liked Songs and other people's cannot. */
export const isEditable = (p: PlaylistSummary) => p.manual && p.mine && !p.liked;
/** Yours to share, rename, detach or delete. */
export const isMine = (p: PlaylistSummary) => p.mine && !p.liked;

export const sharingApi = {
  follow: (name: string, on: boolean) => invoke<PlaylistSummary[]>("follow_playlist", { name, on }),
  seen: (name: string) => invoke<void>("playlist_seen", { name }),
  usernames: () => invoke<{ enabled: boolean; usernames: string[] }>("usernames"),
  setVisibility: (name: string, visibility: string, sharedWith: string[]) =>
    invoke<PlaylistSummary[]>("set_playlist_visibility", { name, visibility, sharedWith }),
  copy: (name: string, newName?: string) => invoke<PlaylistSummary[]>("copy_playlist", { name, newName: newName ?? null }),
  detach: (name: string) => invoke<PlaylistSummary[]>("detach_playlist", { name }),
};

/** Cover image for any track: the server's for library songs, the remote one for online songs. */
export function artFor(t: Track, size: 150 | 300 | 600 = 150): string {
  return t.online ? t.online.cover : coverUrl(t.id, size);
}

// ── Artist profile (about panel beside the lyrics) ─────────────────────

export interface ArtistProfile {
  name: string;
  bio: string;
  origin: string;
  /** When a group formed, or when a solo artist was born (see is_group). */
  born_or_formed: string;
  genre: string;
  is_group: boolean | null;
}

export interface ArtistInfo {
  profile: ArtistProfile | null;
  art: { photo_url?: string | null; photo_version?: number | null } | null;
}

const artistCache = new Map<string, Promise<ArtistInfo | null>>();

/** The server's profile and photo for an artist. `seed` lets the server fill
 *  in a profile it has never made (library artists only). */
export function artistInfo(name: string, seed: boolean): Promise<ArtistInfo | null> {
  let p = artistCache.get(name);
  if (!p) {
    p = invoke<ArtistInfo | null>("artist_info", { name, seed });
    p.catch(() => artistCache.delete(name));
    artistCache.set(name, p);
  }
  return p;
}

export const artistPhotoUrl = (path: string, version?: number | null) =>
  `${MEDIA_ORIGIN}/artist-art?path=${encodeURIComponent(path)}&v=${version ?? 0}`;

/** The artist the server files a song's profile under: the album artist,
 *  else the first credited artist. */
export function profileArtist(t: Track): string {
  const aa = (t.album_artist || "").trim();
  if (aa && !/^various artists$/i.test(aa)) return aa;
  return (t.artists?.[0] || t.artist.split(/;|,/)[0] || "").trim();
}
