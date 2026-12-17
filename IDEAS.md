# Ideas index

Passing ideas, parked with enough detail to pick up later. Newest first.

## Pick a different version of a song, and trim dead sound (2026-12-17) — IDEA

**Problem:** the server's automatic match sometimes picks a live version or an odd edit of a song. Some songs also have up to 20 seconds of silence or noise at the start and end.

**Want:** (1) a way to swap a song for a better match: show a few other versions (studio, live, remix, length) and pick one, keeping its likes and playlists. (2) An editor, maybe admin only, to trim the start and end of a song.

**Not yet checked:** whether the server can re-download a song from a chosen source and keep its place in playlists, and whether trimming should change the file on the server or only be skipped during playback (no file change; easy to undo).

## Paste a Spotify playlist or album link (2026-12-17) — BUILT (not released yet)

**Want:** pasting a playlist or album link downloads it all on the server at once, like the server's web page does (today the app sends it as one song and the server refuses: "Only Spotify track URLs are supported here"). A small card then asks where the songs go: Add to Liked, Add to playlist, or New playlist (named after the source). A Cancel button cancels the whole download; there is no plain close button. The download itself runs in the server queue, so closing the app doesn't stop it.

**Server facts:** resolve the link with `GET /api/url?url=` (songs), then `POST /api/download/batch` with `songs`, `playlist_url` and `skip_if_in_library`. The server has no "like it when it arrives" or "add it to a playlist when it arrives", so the app does those after each sync. Cancel = `DELETE /api/queue/item?song_id=` for each job.

## Server queue in the app (2026-12-17) — IDEA

**Want:** see the server's download queue in the app, like the server's Queue page (in progress, waiting, failed, playlist downloads with progress bars), but without its giant list on the front page. Place: a "Server queue" tab in Downloads, or a "Queued downloads" section on Home. Songs on their way should show that they're being added.

**Server facts:** `GET /api/queue` lists jobs with `status`, `progress` and `position` (place in line); `GET /api/queue/state` says whether it's paused. Not yet checked: whether a paired device may call these.

## Heart on a song far down the server queue (2026-12-17) — IDEA

**Problem:** on a server with 700+ songs waiting, a hearted song from outside the library pulses until its turn comes, which looks broken. **Want:** show it as queued (or liked at once) instead of pulsing, e.g. a solid heart with a small clock and "In the server queue, #412; liked when it arrives". The server can only like a song once it's in the library.

## Smart shuffle: sprinkle in similar songs (2026-12-15) — DONE

**Want:** like Spotify's Smart Shuffle: while a playlist plays shuffled, songs similar to the ones in it are mixed in at random. They are marked in the queue and not added to the playlist.

**Related:** "Keep playing after a playlist ends" below; both can use the same similar-songs lookup as radio.

## Keep playing after a playlist ends (2026-12-15) — DONE

**Want:** when a playlist (or album, or any other list) runs out, the music carries on like radio does, instead of stopping.

**Now:** playing a list queues all of it and playback stops after the last song. Only Start radio tops the queue up.

**Proposed:** still queue the whole list, then start adding similar songs once fewer than 10 are left (the existing `topUpRadio` in `src/player/store.ts`). Not while repeat is on or the app is offline. On/off switch in Settings → Playback.

## Live progress on the Downloads page (2026-12-03) — DONE

**Want:** when you start a download and open Downloads, the song is already listed while it downloads, with a highlighted progress bar across its row. When it finishes, the row stays highlighted until you press the Clear button at the top of the page.

## Lyrics page (2026-11-07) — DONE (mic button in the player bar)

**Want:** a lyrics view that sits over the main list (playlist area), opened from a button in the player bar to the right of the song time.

**Source:** the server already fetches lyrics at download time (LRCLIB, then NetEase) and serves them at `GET /lyrics?file=…` → `{synced, plain}` (upstream `frontend/src/model/lyrics.js`, `downtify/lyrics.py`). Streamed songs that are not in the library have no file, so they would need a direct LRCLIB lookup from the app.

## Editable imported playlists (2026-10-20) — DONE upstream in 3.7.0 as "Detach from source"

**Want:** add, remove and reorder songs on a playlist that was imported from a Spotify or YouTube Music link.

**Blocker:** the server refuses with "is imported and cannot be edited" (`downtify/manual_playlists.py`, `_require_manual`). Imported playlists stay tied to their source so the server can re-check it and download missing songs.

**Routes:** upstream issue henriquesebastiao/downtify#465 (filed 2026-10-20), or a fork that lets an imported playlist be "detached" into an editable one. App-side workaround: select all, Add to playlist, New playlist, which makes an editable copy.

## Public / shared playlists (2026-10-20) — DONE upstream in 3.7.0 (view-only sharing, follow, save a copy)

**Want:** a switch on a playlist that lets other users on the same Downtify server see and play it. Today playlists are private to their owner and only admins see everyone's.

**Blocker:** this is a server feature. The Downtify server has no visibility flag, endpoint or schema field for sharing (checked `downtify/api.py` `_playlist_visible` and `_filter_playlists_for`, `manual_playlists.py`, `playlist_catalog.py`, docs/features/users.md).

**What it would take:**
1. Server: a `visibility` (private/public) field on the playlist owner records, honoured in `_playlist_visible`, plus `PUT /api/library/playlists/visibility` and the same under `/api/v1`.
2. Web UI: a toggle on the playlist page.
3. This app: a toggle on the playlist page, next to "Keep synced to this PC".

**Routes:** upstream issue henriquesebastiao/downtify#465 (filed 2026-10-20), or run a small fork of the server container.

- **Drag to reorder songs in a playlist** (2026-10-24). The server has no reorder endpoint (add/remove only, adds go to the end). Parked: ask upstream for a "reorder" option, asked in a comment on henriquesebastiao/downtify#488 on 2026-10-24, then build drag-to-reorder on it. A client-only workaround (remove the tail, re-add in order) works but leaves a playlist short if the second call fails.
