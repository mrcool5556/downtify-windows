# Downtify for Windows

A Windows desktop client for a self-hosted [Downtify](https://github.com/henriquesebastiao/downtify) music server. Pair it once, and it keeps a local copy of your library index and the songs you choose, so it still opens and plays your music when the server is down.

Built with Tauri 2, React and Rust. Early and under active development; expect rough edges. Issues and ideas are welcome.

<p align="center">
  <img src="docs/screenshots/tour.gif" alt="A 30-second tour: the eight colour themes, Modern and Heavy controls, Discover with Like this and Start radio, sorting a playlist, and the mini player fading over the desktop" width="860">
</p>
<p align="center"><sub>A quick tour: themes, Heavy controls, Discover, sorting and the mini player.</sub></p>

<p align="center">
  <img src="docs/screenshots/full-window.png" alt="The full window: Home with recently added albums and songs, playlists in the sidebar, player bar at the bottom" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/mini-solid.png" alt="Mini player" width="420">
  &nbsp;
  <img src="docs/screenshots/mini-drawer-faded.png" alt="Mini player with the up-next drawer open, faded over the desktop" width="420">
</p>
<p align="center"><sub>The full window, and the mini player (Ctrl+M) solid and faded over the desktop.</sub></p>
<p align="center">
  <img src="docs/screenshots/like-this.png" alt="Discover: new artists for you, with the Like this panel listing songs similar to the one playing" width="860">
</p>
<p align="center"><sub>Discover, with "Like this" open: songs similar to the one playing, and Start radio.</sub></p>

## What it does

- **Discover** new artists, albums, playlists and charts from your server's suggestions; **Like this** and **Start radio** play songs similar to the current one, and the heart on a song you don't have saves it to the server and likes it.
- **Sort** any song list by clicking Title, Artist, Album or Time.
- **Pairs** with your Downtify server using the same pairing code flow as the Android app. The device token lives in Windows Credential Manager.
- **Syncs** your songs, albums, artists, playlists and likes into a local SQLite index using the server's delta-sync API, so re-syncs are cheap.
- **Plays** your music: local file first, otherwise streamed from the server (original quality, or Opus 160 kbps when away from home). Player bar with seek, volume, shuffle, repeat, queue, likes, Windows media keys, and Back / Play-Pause / Forward buttons under the taskbar preview. The song list follows the music, gliding the next song to the middle unless you've scrolled away, and **⌖** jumps back to the playing song.
- **Lyrics** for the song playing, over the song list. Synced lyrics follow along and clicking a line jumps there; an about panel shows the song and artist. Lyrics come from your server, or from LRCLIB when the server has none.
- **Downloads** songs or whole playlists to your music folder (default `Music\Downtify`, changeable), mirroring the server's folder layout as ordinary tagged files other players can use. Three at a time, resumable. The Downloads page lists songs as they come in, with a bar filling across each row; finished ones stay highlighted until you clear them. "Sync to this PC" on a playlist downloads it and pulls new additions after every sync, and **Show in File Explorer** on a downloaded song opens its folder with the file selected.
- **Works offline**: with the server unreachable the app shows your local library and plays downloaded songs. Songs deleted on the server stay on your PC, marked, until you remove them.
- **Edits playlists** after an optional one-time sign-in: create, rename, add and remove songs, drag and drop between playlists (or drag the playing song from the player bar), Ctrl+A and multi-select. Playlists show each song's place; drag to reorder, flip the order, and choose whether to add duplicates (reordering needs Downtify 3.10+). Dropping songs on Liked Songs likes them all, with progress shown in the seek bar. The sidebar's own list of playlists sorts A–Z, by recently added, or in your own order: drag playlists where you want them (kept on this PC).
- **Its own right-click menus** everywhere, including Cut / Copy / Paste in text boxes, and spelling fixes drawn from your own song, artist and album names.
- **Shares playlists** (Downtify 3.7+): make a playlist private, shared with named people, or public; see "Shared with me" and "Public playlists" in the sidebar; follow public ones, save a copy of any you can open, and detach an imported playlist to make it editable.
- **Home** page with recently added albums and songs, recently played, and your playlists front and centre.
- **Mini player** (Ctrl+M): a small always-on-top bar with playback, heart, download, volume, an up-next drawer, and adjustable opacity that fades only the background, with outlined text and buttons so they stay readable over any wallpaper or game. It has its own look, including window styles that sit pressed into the desktop (Recessed, with adjustable depth).
- **Themes**: ten colour themes from our UI/UX design library (Downtify, Studio Light, Studio Dark, Retro Console, Arcade, Night Glass, Machined, Machined Light, Cozy, Lavender Glass) and a mix-and-match **Style** card: buttons (Flat, Lipped, Raised, Inset, Neon, Cut paper, 90s bevel), fonts, corners, windows and cards, lip metal, text fields and switches, each picked on its own. Every option is a tile with a live sample, and the keyboard works too (Tab between rows, arrow keys to pick). Six one-click presets (Downtify, Studio, Gold arcade, Paper desk, Retro 95, Synth night) you can hide or restore, your own saved mixes, and per-part button styles under Advanced. Changes show at once; **Save look** keeps them, or undo them before you leave the page. The sun/moon button swaps between two whole looks, one dark and one light, each with its own theme and style.
- **Frameless window**, tray icon with close-to-tray and start-with-Windows, global search that also takes a Spotify, YouTube or YouTube Music link to download. A card above the player bar then shows the song with Play and View, or says it was already in your library (Downtify 3.15+ skips the download).

Plays are reported to the server the way the web player does (queued while offline), and the server's Activity page sees what is playing.

## Install

Download the latest installer from the [Releases page](https://github.com/mrcool5556/downtify-windows/releases) and run it. It is unsigned, so Windows SmartScreen warns on first run. After that, updates arrive inside the app: a dot on Settings, release notes under About, and a one-click Update that checks the download against GitHub's checksum before installing. Windows 11 ships WebView2; on Windows 10 the installer fetches it if needed.

**On 0.6.0 or older?** The Update button in those versions closes Downtify without installing anything. **[⬇️ Download the latest installer](https://github.com/mrcool5556/downtify-windows/releases/latest)** and run it once; from 0.6.1 on, updates work from inside the app.

On first launch, type your server address, press Check, then open **Settings → Apps → Pair a phone** on the server's web page and enter the code.

## Build from source

Requirements: Node 20+, pnpm, Rust stable, the Tauri CLI (`cargo install tauri-cli --version '^2'`).

```bash
pnpm install
cargo tauri dev
```

Installer (NSIS) into `src-tauri/target/release/bundle/nsis`:

```bash
cargo tauri build
```

The installer uses our own copy of Tauri's NSIS template, `src-tauri/nsis/installer.nsi`, taken from tauri-cli 2.12.3; it changes the "already installed" page into a plain Update page. **After upgrading the Tauri CLI**, take the new version's template (`crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi` in the tauri repo, at the `tauri-cli-vX` tag), redo the edits marked `Downtify:`, and update the version in its header comment. Until then, builds keep working on the old template but miss Tauri's installer fixes.

## Layout

- `src/` React frontend: `views/` (Setup, Library with Home, Downloads, Settings, ThemePage), `components/` (player bar, queue, lyrics, context and text menus, download button), `player/store.ts` (the audio engine and queue), `downloads.ts`, `layout.tsx` (preferences and looks), `themes.ts` / `themes.css` / `mix.css` (themes and the style mix; `mix.css` is generated by `scripts/gen_mix.py`).
- `src-tauri/src/` Rust: `server.rs` (Downtify client API), `db.rs` (local SQLite), `downloads.rs` (download manager), `media.rs` (local file and cover protocol), `smtc.rs` (Windows media keys), `thumbbar.rs` (taskbar preview buttons), `commands.rs`, `settings.rs`.

Settings live in `%APPDATA%\dev.george.downtify\settings.json`, the library index in `%APPDATA%\dev.george.downtify\library.sqlite`, cached covers under `%LOCALAPPDATA%\dev.george.downtify`.

## Status

| Area | State |
|------|-------|
| Pairing, sync, browse | done |
| Player, media keys, queue | done |
| Downloads, keep-synced playlists, offline | done |
| Playlist editing, context menus, drag and drop | done |
| Playlist sharing, follow, save a copy, detach (server 3.7+) | done |
| Tray icon, close to tray, start with Windows | done |
| Mini player, frameless window, themes | done |
| In-app updates from GitHub releases | done |
| Theme page, Heavy controls, responsive mini, library-wide search | done |
| Style mix, presets, two light/dark looks, mini window looks | done |
| Lyrics, playlist reordering, own menus and spellcheck | done |
| Sidebar playlist order, live download rows, pasted-link card | done |
| Taskbar preview buttons, list follows the playing song | done |
| Gapless, equaliser | not planned yet |

Sharing and detaching need Downtify 3.7.0 or newer on the server (added in response to [henriquesebastiao/downtify#465](https://github.com/henriquesebastiao/downtify/issues/465)). Older servers still work for everything else.

## Licence

AGPL-3.0. See [LICENSE](LICENSE).
