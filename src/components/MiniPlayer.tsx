import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Settings, artFor, coverUrl, fmtDuration, playerApi } from "../api";
import { usePlayer, usePlayerProgress } from "../player/usePlayer";
import { likeBus } from "../likeBus";
import { DownloadButton } from "./DownloadButton";
import { WindowControls } from "./WindowControls";
import { MiniStrip } from "./MiniStrip";
import { saveAndLike, usePendingLike } from "../saveLike";
import { useContextMenu } from "./ContextMenu";
import { groupStyle, useLayout } from "../layout";
import { OpacityBackgroundIcon, OpacityWindowIcon, PauseOutlineIcon, PinIcon, PlayOutlineIcon, RepeatIcon, RepeatOneIcon, ShuffleIcon, SmartShuffleIcon, shuffleLabel, VolumeIcon, NextIcon, PrevIcon } from "./Icons";

interface Props {
  settings: Settings;
  online: boolean;
  onSettings: (s: Settings) => void;
  onRestoreFull: () => void;
}

export function MiniPlayer({ settings, online, onSettings, onRestoreFull }: Props) {
  const p = { ...usePlayer(), ...usePlayerProgress() };
  const { player, current } = p;
  const [coverOk, setCoverOk] = useState(true);
  const fadeTimer = useRef<number | undefined>(undefined);
  const ctx = useContextMenu();
  const [strip, setStrip] = useState(false);
  const handleDrag = useRef<{ y: number; dragging: boolean } | null>(null);

  // Solid while hovered, back to the chosen opacity a second after leaving.
  const [hovered, setHovered] = useState(false);
  const windowMode = settings.mini_opacity_mode === "window";
  function onEnter() {
    window.clearTimeout(fadeTimer.current);
    setHovered(true);
    if (windowMode) invoke("window_opacity_now", { percent: 100 }).catch(() => {});
  }
  function onLeave() {
    window.clearTimeout(fadeTimer.current);
    fadeTimer.current = window.setTimeout(() => {
      setHovered(false);
      if (windowMode) invoke("window_opacity_now", { percent: settings.mini_opacity }).catch(() => {});
    }, 1000);
  }
  useEffect(() => () => window.clearTimeout(fadeTimer.current), []);
  const bgAlpha = windowMode || hovered ? 1 : settings.mini_opacity / 100;

  // Narrower mini: keys shrink from ~520px to ~420px, then items hide one by one.
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.round(entries[0].contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = useLayout();
  const heavyKeys = groupStyle("play", layout, true) === "heavy" || groupStyle("skip", layout, true) === "heavy";
  const w = width - (heavyKeys ? 28 : 0);
  const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
  // Full size until shuffle and repeat fold away (~420px); then, sharing the
  // right column with the heart, 100% down to 80% at the 300px minimum.
  const k = w >= 420 ? 1 : 0.8 + 0.2 * clamp01((w - 300) / 120);
  const hidden = {
    toggles: w < 420 || !layout.show.toggles,
    volume: !layout.show.volume,
    prev: w < 370,
    download: w < 345 || !layout.show.download,
    heart: !layout.show.heart,
  };
  // Narrow: play and next move into the right column beside the heart,
  // so the song name gets the middle. The heart itself never hides by width.
  const compact = w < 420;
  const widthClasses = [
    w < 420 && "w-toggles",
    w < 370 && "w-prev",
    w < 345 && "w-download",
    compact && "w-compact",
  ]
    .filter(Boolean)
    .join(" ");

  const controls = (
    <div className="mini-controls">
      <button className="icon k-skip k-prev" onClick={() => player.previous()} disabled={!current} title="Previous">
        <PrevIcon />
      </button>
      <button className="icon big mini-play k-play" onClick={() => player.toggle()} disabled={!current && p.queue.length === 0} title="Play / pause">
        {p.playing ? <PauseOutlineIcon /> : <PlayOutlineIcon />}
      </button>
      <button className="icon k-skip" onClick={() => player.next()} disabled={!current} title="Next">
        <NextIcon />
      </button>
    </div>
  );

  // As many upcoming songs as a dragged-open drawer can show (it scrolls past that).
  const upcoming = p.order.slice(p.cursor + 1, p.cursor + 101).map((qi) => ({ qi, t: p.queue[qi] }));
  const pct = p.duration ? (p.position / p.duration) * 100 : 0;
  // The drawer is open whenever the window is taller than the bar.
  const MINI_BAR = 102;
  const [winH, setWinH] = useState(window.innerHeight);
  useEffect(() => {
    const on = () => setWinH(window.innerHeight);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const expanded = winH > MINI_BAR + 30;

  const pendingLike = usePendingLike(current);
  async function toggleLike() {
    if (!current || !online) return;
    if (current.online) {
      await saveAndLike(current);
      return;
    }
    try {
      const liked = await playerApi.setLike(current.id, !current.liked);
      likeBus.emit(current.id, liked);
    } catch {
      /* ignore */
    }
  }

  const env = { online, playlists: [], setNotice: () => {}, reloadPlaylists: () => {}, promptNewPlaylist: () => {}, currentPlaylist: undefined };


  return (
    <div
      ref={rootRef}
      className={`mini ${bgAlpha < 1 ? "faded" : ""} ${widthClasses}`}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      data-tauri-drag-region
      style={{ "--mini-alpha": bgAlpha, "--mini-k": k } as React.CSSProperties}
    >
      {ctx.menu}
      {strip && current && (
        <MiniStrip track={current} online={online} shuffle={p.shuffle} smart={p.smart} repeat={p.repeat} onClose={() => setStrip(false)} onOpenFull={onRestoreFull} />
      )}

      <div
        className="mini-main"
        data-tauri-drag-region
        onContextMenu={(e) => {
          e.preventDefault();
          if ((e.target as HTMLElement).closest(".mini-track")) return;
          if (current) setStrip(true);
        }}
      >
        <div
          className="mini-track"
          data-tauri-drag-region
          onContextMenu={(e) => {
            e.preventDefault();
            if (current) setStrip(true);
          }}
        >
          {current && coverOk && current.has_cover ? (
            <img className="mini-art" src={artFor(current, 150)} alt="" key={current.id} onError={() => setCoverOk(false)} draggable={false} data-tauri-drag-region />
          ) : (
            <div className="mini-art placeholder" data-tauri-drag-region>
              ♫
            </div>
          )}
          <div className="mini-meta" data-tauri-drag-region>
            <div className="mini-title" data-tauri-drag-region>{current ? current.title || current.file : "Nothing playing"}</div>
            <div className="mini-sub" data-tauri-drag-region>{current ? current.artist : "Open the full window to pick a song"}</div>
          </div>
        </div>

        <div className="mini-center" data-tauri-drag-region>
          {!compact && controls}
          <div className="mini-modes">
            <button className={`icon k-toggle ${p.shuffle ? "on" : ""}`} onClick={() => player.cycleShuffle()} title={shuffleLabel(p.shuffle, p.smart)}>
              {p.smart ? <SmartShuffleIcon /> : <ShuffleIcon />}
            </button>
            <button className={`icon k-toggle ${p.repeat !== "off" ? "on" : ""}`} onClick={() => player.cycleRepeat()} title={`Repeat: ${p.repeat}`}>
              {p.repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
            </button>
          </div>
        </div>

        <div className="mini-side">
          <div className="mini-side-row chrome">
            <button
              className={`icon pin ${settings.mini_pinned ? "on" : ""}`}
              onClick={() => invoke<Settings>("set_mini_pinned", { on: !settings.mini_pinned }).then(onSettings).catch(() => {})}
              title={settings.mini_pinned ? "Pinned above other windows (click to unpin)" : "Pin above other windows"}
            >
              <PinIcon />
            </button>
            <WindowControls onRestoreFull={onRestoreFull} />
          </div>
          <div className="mini-side-row">
            {compact && controls}
            {current ? (
              <>
                <button
                  className={`icon heart k-status k-heart ${current.liked || pendingLike?.state === "liked" ? "on" : ""}`}
                  onClick={toggleLike}
                  disabled={!online || (!!current.online && !!pendingLike && pendingLike.state !== "failed" && pendingLike.state !== "liked")}
                  title={current.online ? (pendingLike ? (pendingLike.state === "liked" ? "Saved and liked" : "Saving to your library…") : "Save to your library and like it") : current.liked ? "Unlike" : "Like"}
                >
                  {current.online ? (pendingLike?.state === "liked" ? "♥" : pendingLike && pendingLike.state !== "failed" ? <span className="heart-saving">♥</span> : "♡") : current.liked ? "♥" : "♡"}
                </button>
                {!current.online && (
                  <span className="k-status k-dl-wrap">
                    <DownloadButton track={current} online={online} size={16} />
                  </span>
                )}
              </>
            ) : (
              <span />
            )}
          </div>
          <div className="mini-side-row">
            <label className="mini-volume" title="Volume (scroll to change by 2)">
              <span>
                <VolumeIcon muted={p.muted || p.volume === 0} />
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={p.muted ? 0 : Math.round(p.volume * 100)}
                style={{ backgroundSize: `${p.muted ? 0 : p.volume * 100}% 100%` }}
                onChange={(e) => player.setVolume(Number(e.target.value) / 100)}
                onWheel={(e) => {
                  e.preventDefault();
                  player.setVolume((p.muted ? 0 : p.volume) + (e.deltaY < 0 ? 0.02 : -0.02));
                }}
              />
            </label>
          </div>
        </div>
      </div>

      <input
        className="mini-seek"
        type="range"
        min={0}
        max={p.duration || 0}
        step={0.5}
        value={Math.min(p.position, p.duration || 0)}
        onChange={(e) => player.seek(Number(e.target.value))}
        disabled={!current || !p.duration}
        style={{ backgroundSize: `${pct}% 100%` }}
        title={`${fmtDuration(p.position)} / ${fmtDuration(p.duration)}`}
      />

      {expanded && (
        <div className="mini-drawer">
          <div className="mini-drawer-head">
            <span>Up next</span>
            <span className="mini-opacity-ctl">
              <button
                className="icon"
                onClick={() => invoke<Settings>("set_mini_opacity_mode", { mode: windowMode ? "background" : "window" }).then(onSettings).catch(() => {})}
                title={windowMode ? "Fading the whole window. Click to fade only the background" : "Fading only the background; song stays solid. Click to fade the whole window"}
              >
                {windowMode ? <OpacityWindowIcon /> : <OpacityBackgroundIcon />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={settings.mini_opacity}
                style={{ backgroundSize: `${settings.mini_opacity}% 100%` }}
                title={`Opacity ${settings.mini_opacity}%`}
                onChange={(e) => invoke<Settings>("set_mini_opacity", { percent: Number(e.target.value) }).then(onSettings).catch(() => {})}
              />
              <small>{settings.mini_opacity}%</small>
            </span>
          </div>
          <div className="mini-queue">
            {upcoming.length === 0 && <div className="mini-queue-empty">End of queue</div>}
            {upcoming.map(({ qi, t }, i) => (
              <button key={`${qi}-${i}`} className="mini-next-item" onClick={() => player.playQueueIndex(qi)} title="Play now">
                <span className="q-title">{t.title}</span>
                <span className="q-sub">
                  {t.auto === "mix" && <span className="q-mix" title="Similar song, mixed in by Smart Shuffle">✦ </span>}
                  {t.artist}
                </span>
                <small>{fmtDuration(t.duration)}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        className="mini-handle"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          // Keep receiving moves after the pointer leaves the thin handle.
          e.currentTarget.setPointerCapture(e.pointerId);
          handleDrag.current = { y: e.clientY, dragging: false };
        }}
        onPointerMove={(e) => {
          const d = handleDrag.current;
          if (!d || d.dragging || Math.abs(e.clientY - d.y) < 4) return;
          d.dragging = true;
          // Hand the rest of the drag to Windows: smooth, native resizing from the bottom edge.
          e.currentTarget.releasePointerCapture(e.pointerId);
          getCurrentWindow()
            .startResizeDragging("South")
            .catch((err) => console.warn("resize drag refused", err));
        }}
        onPointerUp={() => {
          const d = handleDrag.current;
          handleDrag.current = null;
          if (!d || d.dragging) return;
          // A plain click: close, or reopen to the height you last dragged to.
          if (expanded) {
            try {
              localStorage.setItem("downtify.miniOpenH", String(window.innerHeight));
            } catch {
              /* fine */
            }
            invoke<Settings>("set_mini_height", { height: MINI_BAR }).then(onSettings).catch(() => {});
          } else {
            let h = MINI_BAR + 168;
            try {
              const saved = Number(localStorage.getItem("downtify.miniOpenH"));
              if (saved > MINI_BAR + 30) h = saved;
            } catch {
              /* fine */
            }
            invoke<Settings>("set_mini_height", { height: h }).then(onSettings).catch(() => {});
          }
        }}
        onPointerCancel={() => (handleDrag.current = null)}
        title={expanded ? "Drag to resize up next, click to close" : "Drag down to open up next, or click"}
      >
        <span className="mini-handle-bar" />
        <span className="mini-handle-arrow">{expanded ? "⌃" : "⌄"}</span>
      </button>
    </div>
  );
}
