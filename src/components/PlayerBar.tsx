import { useState } from "react";
import { artFor, coverUrl, fmtDuration, playerApi } from "../api";
import { usePlayer, usePlayerProgress } from "../player/usePlayer";
import { likeBus } from "../likeBus";
import { useTaskProgress } from "../taskProgress";
import { DownloadButton } from "./DownloadButton";
import { saveAndLike, usePendingLike } from "../saveLike";
import { MiniIcon, LyricsIcon, RepeatIcon, RepeatOneIcon, ShuffleIcon, SmartShuffleIcon, shuffleLabel, VolumeIcon, DiscoverIcon, NextIcon, PauseFillIcon, PlayFillIcon, PrevIcon } from "./Icons";
import { useContextMenu } from "./ContextMenu";
import { navBus } from "../navBus";
import { startDrag, trackMenu } from "../views/Library";
import { useEffect, useState as useState2 } from "react";
import { api, PlaylistSummary, playlistsApi } from "../api";

export function PlayerBar({ online, onReveal, onMini }: { online: boolean; onReveal: () => void; onMini: () => void }) {
  const p = { ...usePlayer(), ...usePlayerProgress() };
  const { player, current } = p;
  const [likeBusy, setLikeBusy] = useState(false);
  const [coverOk, setCoverOk] = useState(true);
  const ctx = useContextMenu();
  const [playlists, setPlaylists] = useState2<PlaylistSummary[]>([]);
  useEffect(() => {
    if (ctx.isOpen) return;
    api.listPlaylists().then(setPlaylists).catch(() => {});
  }, [ctx.isOpen, current?.id]);
  const [barNotice, setBarNotice] = useState2("");
  useEffect(() => {
    if (!barNotice) return;
    const t = setTimeout(() => setBarNotice(""), 4000);
    return () => clearTimeout(t);
  }, [barNotice]);
  const env = {
    online,
    playlists,
    setNotice: setBarNotice,
    reloadPlaylists: () => api.listPlaylists().then(setPlaylists).catch(() => {}),
    promptNewPlaylist: () => setBarNotice("Create playlists from the + in the sidebar"),
    currentPlaylist: undefined,
  };
  async function addToPlaylist(name: string, ids: string[]) {
    try {
      const r = await playlistsApi.editTracks(name, ids, []);
      setPlaylists(r.playlists);
      setBarNotice(r.added ? `Added to "${name}"` : `Already in "${name}"`);
    } catch (e) {
      setBarNotice(String(e));
    }
  }

  const task = useTaskProgress();
  const pendingLike = usePendingLike(current);
  async function toggleLike() {
    if (!current || likeBusy || !online) return;
    if (current.online) {
      await saveAndLike(current);
      return;
    }
    setLikeBusy(true);
    try {
      const liked = await playerApi.setLike(current.id, !current.liked);
      likeBus.emit(current.id, liked);
    } catch {
      /* banner elsewhere */
    } finally {
      setLikeBusy(false);
    }
  }

  const pct = p.duration ? (p.position / p.duration) * 100 : 0;

  return (
    <footer className="playerbar">
      {ctx.menu}
      <div
        className="pb-track"
        draggable={!!current && !current.online}
        onDragStart={(e) => current && !current.online && startDrag(e, [current])}
        title={current && !current.online ? "Drag onto a playlist to add it" : undefined}
        onContextMenu={(e) => current && ctx.open(e, trackMenu([current], env, { playFirst: () => player.play(), addToPlaylist }))}>
        {current ? (
          <>
            {coverOk && current.has_cover ? (
              <img className="pb-art" src={artFor(current, 150)} alt="" onError={() => setCoverOk(false)} key={current.id} />
            ) : (
              <div className="pb-art placeholder">♫</div>
            )}
            <div className="pb-meta">
              <button className="pb-title linkish" title="Show the list this is playing from" onClick={onReveal}>
                {current.title || current.file}
              </button>
              <div className="pb-sub" title={`${current.artist} — ${current.album}`}>
                {current.artist_id ? (
                  <button
                    className="cell-link"
                    title="Go to artist"
                    onClick={() => navBus.go({ artist_id: current.artist_id, artist: current.album_artist || current.artist })}
                  >
                    {current.artist}
                  </button>
                ) : (
                  current.artist
                )}
                {current.album ? (
                  <>
                    {" — "}
                    {current.album_id ? (
                      <button
                        className="cell-link"
                        title="Go to album"
                        onClick={() => navBus.go({ album_id: current.album_id, album: current.album, album_artist: current.album_artist, artist_id: current.artist_id, cover_track_id: current.id })}
                      >
                        {current.album}
                      </button>
                    ) : (
                      current.album
                    )}
                  </>
                ) : null}
                {!current.local_path && <span className="pb-stream" title="Streaming from the server"> · streaming</span>}
              </div>
            </div>
            <button
              className={`icon heart k-status k-heart ${current.liked || pendingLike?.state === "liked" ? "on" : ""}`}
              onClick={toggleLike}
              disabled={!online || likeBusy || (!!current.online && !!pendingLike && pendingLike.state !== "failed")}
              title={
                !online
                  ? "Likes need the server"
                  : current.online
                    ? pendingLike?.state === "liked"
                      ? "Saved to your library and liked"
                      : pendingLike?.state === "failed"
                        ? `Couldn't save: ${pendingLike.error}. Click to try again`
                        : pendingLike
                          ? "Saving to your library; it will be liked when it arrives"
                          : "Save to your library and like it"
                    : current.liked
                      ? "Unlike (Ctrl+L)"
                      : "Like (Ctrl+L)"
              }
            >
              {current.online ? (pendingLike?.state === "liked" ? "♥" : pendingLike && pendingLike.state !== "failed" ? <span className="heart-saving">♥</span> : "♡") : current.liked ? "♥" : "♡"}
            </button>
            {!current.online && (
              <span className="k-status k-dl-wrap">
                <DownloadButton track={current} online={online} size={18} />
              </span>
            )}
          </>
        ) : (
          <div className="pb-meta muted">Nothing playing. Double-click a song to start.</div>
        )}
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button className={`icon k-util ${p.queueOpen && p.panelTab === "like" ? "on" : ""}`} onClick={() => (p.queueOpen && p.panelTab === "like" ? player.setQueueOpen(false) : player.openPanel("like"))} title="Songs like this one">
            <DiscoverIcon />
          </button>
          <button className={`icon k-toggle ${p.shuffle ? "on" : ""}`} onClick={() => player.cycleShuffle()} title={shuffleLabel(p.shuffle, p.smart)}>
            {p.smart ? <SmartShuffleIcon /> : <ShuffleIcon />}
          </button>
          <button className="icon k-skip k-prev" onClick={() => player.previous()} title="Previous (Ctrl+Left)" disabled={!current}>
            <PrevIcon />
          </button>
          <button className="icon big k-play" onClick={() => player.toggle()} title="Play/Pause (Space)" disabled={!current && p.queue.length === 0}>
            {p.playing ? <PauseFillIcon /> : <PlayFillIcon />}
          </button>
          <button className="icon k-skip" onClick={() => player.next()} title="Next (Ctrl+Right)" disabled={!current}>
            <NextIcon />
          </button>
          <button className={`icon k-toggle ${p.repeat !== "off" ? "on" : ""}`} onClick={() => player.cycleRepeat()} title={`Repeat: ${p.repeat}`}>
            {p.repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
          </button>
          <button
            className={`icon k-util ${p.lyricsOpen ? "on" : ""}`}
            onClick={() => player.setLyricsOpen(!p.lyricsOpen)}
            title={p.lyricsOpen ? "Hide lyrics" : "Lyrics"}
          >
            <LyricsIcon />
          </button>
        </div>
        {task ? (
          // A batch job (liking a big list) borrows the seek bar to show its progress.
          <div className="pb-seek" title={`${task.label}… ${task.done} of ${task.total}`}>
            <span className="pb-time">{task.done}</span>
            <input type="range" className="task" min={0} max={task.total} value={task.done} disabled readOnly style={{ backgroundSize: `${(task.done / task.total) * 100}% 100%` }} />
            <span className="pb-time">{task.total}</span>
          </div>
        ) : (
        <div className="pb-seek">
          <span className="pb-time">{fmtDuration(p.position)}</span>
          <input
            type="range"
            min={0}
            max={p.duration || 0}
            step={0.5}
            value={Math.min(p.position, p.duration || 0)}
            onChange={(e) => player.seek(Number(e.target.value))}
            disabled={!current || !p.duration}
            className={p.loading && current ? "loading" : ""}
            title={p.loading && current ? "Loading…" : undefined}
            style={{ backgroundSize: `${pct}% 100%` }}
          />
          <span className="pb-time">{fmtDuration(p.duration)}</span>
        </div>
        )}
        {(p.error || p.skipNote || barNotice) && (
          <div className={`pb-status ${p.error ? "err" : ""}`} role="status">
            {p.error || p.skipNote || barNotice}
          </div>
        )}
      </div>

      <div className="pb-right">
        <button className="icon k-util" onClick={() => player.toggleMute()} title={p.muted ? "Unmute" : "Mute"}>
          <VolumeIcon muted={p.muted || p.volume === 0} />
        </button>
        <input
          className="pb-volume"
          type="range"
          min={0}
          max={100}
          step={1}
          value={p.muted ? 0 : Math.round(p.volume * 100)}
          onChange={(e) => player.setVolume(Number(e.target.value) / 100)}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 2 : -2;
            player.setVolume((p.muted ? 0 : p.volume) + delta / 100);
          }}
          title="Volume (scroll to change by 2)"
          style={{ backgroundSize: `${p.muted ? 0 : p.volume * 100}% 100%` }}
        />
        <button className={`icon k-util ${p.queueOpen ? "on" : ""}`} onClick={() => player.setQueueOpen(!p.queueOpen)} title="Queue">
          ☰
        </button>
        <button className="icon k-util" onClick={onMini} title="Mini player (Ctrl+M)">
          <MiniIcon />
        </button>
      </div>
    </footer>
  );
}
