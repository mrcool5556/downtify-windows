import { Fragment, forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Track, fmtDuration, homeApi, playerApi, PlaylistSummary, playlistsApi } from "../api";
import { usePlayer } from "../player/usePlayer";
import { likeBus } from "../likeBus";
import { MenuItem, useContextMenu } from "../components/ContextMenu";
import { trackMenu } from "../views/Library";
import { api } from "../api";
import { OnlineList } from "./OnlineList";
import { OnlineSong, libraryIndex, similarTo, songArtist, songKey, toTrack } from "../discover";

/** Side panel width: dragged at its left edge, kept between sessions. */
const QUEUE_W = 320;
const WIDTH_KEY = "downtify.queueWidth";
const clampWidth = (w: number) => Math.round(Math.max(260, Math.min(w, Math.max(320, window.innerWidth * 0.6))));
function loadWidth(): number {
  const n = Number(localStorage.getItem(WIDTH_KEY));
  return n > 0 ? clampWidth(n) : QUEUE_W;
}
function saveWidth(w: number): number {
  try {
    localStorage.setItem(WIDTH_KEY, String(w));
  } catch {
    /* fine */
  }
  return w;
}

/** Rows drawn around the playing song. A huge list would bog the panel down
 *  if every song got a row; more are added on scrolling. */
const ROWS_BEFORE = 5;
const ROWS_AFTER = 20;
const ROWS_STEP = 20;

export function QueuePanel({ online }: { online: boolean }) {
  const { queue, order, cursor, current, player } = usePlayer();
  const currentRef = useRef<HTMLLIElement>(null);
  const ctx = useContextMenu();
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [notice, setNotice] = useState("");
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const { panelTab: tab, radio } = usePlayer();
  const asideRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(loadWidth);
  // Pointer capture keeps the drag ours even when the mouse leaves the
  // window, so letting go anywhere ends it.
  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = asideRef.current?.getBoundingClientRect().width ?? width;
    let w = startW;
    document.body.classList.add("resizing-x");
    const onMove = (ev: PointerEvent) => {
      w = clampWidth(startW + (startX - ev.clientX));
      setWidth(w);
    };
    const onEnd = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onEnd);
      handle.removeEventListener("lostpointercapture", onEnd);
      document.body.classList.remove("resizing-x");
      saveWidth(w);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onEnd);
    handle.addEventListener("lostpointercapture", onEnd);
  }
  // How much of the queue is drawn. It starts over on each song change,
  // which also scrolls back to the playing song.
  const [more, setMore] = useState({ id: "", before: 0, after: 0 });
  const here = current?.id ?? "";
  const { before, after } = more.id === here ? more : { before: 0, after: 0 };
  const first = Math.max(0, cursor - ROWS_BEFORE - before);
  const last = Math.min(order.length, Math.max(cursor, 0) + 1 + ROWS_AFTER + after);
  // Where the similar songs the player added itself begin.
  const similarFrom = order.findIndex((i) => queue[i]?.auto === "tail");
  const listRef = useRef<HTMLOListElement>(null);
  const endRef = useRef<HTMLLIElement>(null);
  // Set when earlier songs are added above, to keep the view still.
  const heightBefore = useRef<number | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && heightBefore.current != null) list.scrollTop += list.scrollHeight - heightBefore.current;
    heightBefore.current = null;
  }, [first]);
  function showEarlier() {
    heightBefore.current = listRef.current?.scrollHeight ?? null;
    setMore({ id: here, before: before + ROWS_STEP, after });
  }
  useEffect(() => {
    const el = endRef.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) setMore({ id: here, before, after: after + ROWS_STEP });
    });
    io.observe(el);
    return () => io.disconnect();
  }, [here, before, after, last, tab]);
  const setTab = (t: "queue" | "recent" | "like") => player.setPanelTab(t);
  const [recent, setRecent] = useState<Track[]>([]);
  useEffect(() => {
    if (tab === "recent") homeApi.recentPlays(50).then(setRecent).catch(() => {});
  }, [tab, current?.id]);
  useEffect(() => likeBus.on((id, liked) => setRecent((ts) => ts.map((t) => (t.id === id ? { ...t, liked } : t)))), []);

  useEffect(() => {
    api.listPlaylists().then(setPlaylists).catch(() => {});
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const jumpToCurrent = useCallback(() => {
    currentRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (tab === "queue") currentRef.current?.scrollIntoView({ block: "start" });
  }, [current?.id, tab]);

  async function addToPlaylist(name: string, ids: string[]) {
    try {
      const r = await playlistsApi.editTracks(name, ids, []);
      setPlaylists(r.playlists);
      setNotice(`Added ${r.added} to "${name}"${r.already?.length ? ` (${r.already.length} already there)` : ""}`);
    } catch (e) {
      setNotice(String(e));
    }
  }

  const env = {
    online,
    playlists,
    setNotice,
    reloadPlaylists: () => api.listPlaylists().then(setPlaylists).catch(() => {}),
    promptNewPlaylist: () => setNotice("Create playlists from the + in the sidebar"),
    currentPlaylist: undefined,
  };

  function menuFor(orderPos: number): MenuItem[] {
    const qi = order[orderPos];
    const t = queue[qi];
    return trackMenu([t], env, {
      playFirst: () => player.playQueueIndex(qi),
      addToPlaylist,
      extra: [{ label: "Remove from queue", onClick: () => player.removeFromQueue(qi) }],
    });
  }

  return (
    <aside className="queue" ref={asideRef} style={{ width }}>
      <div
        className="queue-resizer"
        title="Drag to resize, double-click to reset"
        onPointerDown={startResize}
        onDoubleClick={() => setWidth(saveWidth(QUEUE_W))}
      />
      {ctx.menu}
      <div className="queue-head">
        <div className="seg seg-small tabs2">
          <button className={tab === "queue" ? "on" : ""} onClick={() => setTab("queue")}>
            Queue <small>{queue.length}</small>
          </button>
          <button className={tab === "recent" ? "on" : ""} onClick={() => setTab("recent")}>
            Recent
          </button>
          <button className={tab === "like" ? "on" : ""} onClick={() => setTab("like")} title="Songs like the one playing">
            Like this
          </button>
        </div>
        {tab === "queue" && (
          <button className="icon" onClick={jumpToCurrent} title="Jump to the playing song" disabled={!current}>
            ⌖
          </button>
        )}
        <button className="icon" onClick={() => player.setQueueOpen(false)} title="Close">
          ✕
        </button>
      </div>
      {notice && <div className="toast">{notice}</div>}
      {tab === "like" ? (
        <LikeThis online={online} radio={radio} openMenu={ctx.open} />
      ) : tab === "recent" ? (
        recent.length === 0 ? (
          <div className="empty">Nothing played yet.</div>
        ) : (
          <ol className="queue-list">
            {recent.map((t, i) => (
              <li key={`${t.id}-${i}`}>
                <div
                  className="rowbtn q-row"
                  onDoubleClick={() => player.playList(recent, i, { section: "home", scope: {}, search: "recent-plays", localOnly: false })}
                  onContextMenu={(e) => ctx.open(e, trackMenu([t], env, { playFirst: () => player.playList(recent, i), addToPlaylist }))}
                  title="Double-click to play · right-click for more"
                >
                  <span className="q-main">
                    <span className="q-title">{t.title || t.file}</span>
                    <span className="q-sub">{t.artist}</span>
                  </span>
                  <span className="q-end">
                    <button
                      className={`icon heart ${t.liked ? "on" : ""}`}
                      disabled={!online}
                      onClick={(e) => {
                        e.stopPropagation();
                        playerApi.setLike(t.id, !t.liked).then((liked) => likeBus.emit(t.id, liked)).catch(() => {});
                      }}
                      title={t.liked ? "Unlike" : "Like"}
                    >
                      {t.liked ? "♥" : "♡"}
                    </button>
                    <small>{fmtDuration(t.duration)}</small>
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )
      ) : queue.length === 0 ? (
        <div className="empty">Nothing queued.</div>
      ) : (
        <ol className="queue-list" ref={listRef}>
          {first > 0 && (
            <li className="q-more">
              <button className="link" onClick={showEarlier}>
                Show earlier songs ({first.toLocaleString()})
              </button>
            </li>
          )}
          {order.slice(first, last).map((qi, i) => {
            const pos = first + i;
            return (
            <Fragment key={`${pos}-${qi}`}>
            {pos === similarFrom && (
              <li className="q-divider" title="Added because the list is running out. Turn this off in Settings → Playback.">
                Similar songs
              </li>
            )}
            <QueueRow
              index={qi}
              isCurrent={pos === cursor}
              dim={pos < cursor}
              online={online}
              ref={pos === cursor ? currentRef : undefined}
              onMenu={(e) => ctx.open(e, menuFor(pos))}
              dragging={dragFrom === pos}
              dragOver={dragOver === pos}
              onDragStart={() => setDragFrom(pos)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOver !== pos) setDragOver(pos);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom != null) player.moveInOrder(dragFrom, pos);
                setDragFrom(null);
                setDragOver(null);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setDragOver(null);
              }}
            />
            </Fragment>
            );
          })}
          {last < order.length && (
            <li className="q-more" ref={endRef}>
              {(order.length - last).toLocaleString()} more
            </li>
          )}
        </ol>
      )}
    </aside>
  );
}

interface RowProps {
  index: number;
  isCurrent?: boolean;
  dim?: boolean;
  online: boolean;
  onMenu: (e: React.MouseEvent) => void;
  dragging: boolean;
  dragOver: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}

const QueueRow = forwardRef<HTMLLIElement, RowProps>(function QueueRow(
  { index, isCurrent, dim, online, onMenu, dragging, dragOver, onDragStart, onDragOver, onDrop, onDragEnd },
  ref,
) {
  const { queue, player } = usePlayer();
  const t = queue[index];
  if (!t) return null;

  async function toggleLike(e: React.MouseEvent) {
    e.stopPropagation();
    if (!online) return;
    try {
      const liked = await playerApi.setLike(t.id, !t.liked);
      likeBus.emit(t.id, liked);
    } catch {
      /* keep as is */
    }
  }

  return (
    <li
      ref={ref}
      className={`${isCurrent ? "current" : ""} ${dim ? "dim" : ""} ${dragging ? "dragging" : ""} ${dragOver ? "drag-over" : ""}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.title);
        onDragStart();
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onContextMenu={onMenu}
    >
      <div className="rowbtn q-row" onDoubleClick={() => player.playQueueIndex(index)} title="Double-click to play · drag to reorder · right-click for more">
        <span className="q-main">
          <span className="q-title">{t.title || t.file}</span>
          <span className="q-sub">
            {t.auto === "mix" && <span className="q-mix" title="Similar song, mixed in by Smart Shuffle">✦ </span>}
            {t.artist}
          </span>
        </span>
        <span className="q-end">
          <button className={`icon heart ${t.liked ? "on" : ""}`} disabled={!online} onClick={toggleLike} title={t.liked ? "Unlike" : "Like"}>
            {t.liked ? "♥" : "♡"}
          </button>
          <small>{fmtDuration(t.duration)}</small>
        </span>
        <button
          className="icon q-remove"
          title="Remove from queue"
          onClick={(e) => {
            e.stopPropagation();
            player.removeFromQueue(index);
          }}
        >
          ✕
        </button>
      </div>
    </li>
  );
});


/** The last "Like this" answer, kept so switching tabs doesn't fetch it again. */
let likeCache: { seed: string; title: string; songs: OnlineSong[] } | null = null;

const inList = (songs: OnlineSong[], t: Track) => {
  const k = songKey(t.title, t.artist);
  return songs.some((s) => songKey(s.name, songArtist(s)) === k);
};

/**
 * "Like this": songs similar to the playing one, with Start radio. The list
 * stays put while you play songs from it; "Songs like …" loads a new one.
 */
function LikeThis({ online, radio, openMenu }: { online: boolean; radio: boolean; openMenu: (e: React.MouseEvent, items: MenuItem[]) => void }) {
  const { current, player } = usePlayer();
  const seed = current ? songKey(current.title, current.artist) : "";
  const keep = () => !!likeCache && !!current && (likeCache.seed === seed || inList(likeCache.songs, current));
  const [shown, setShown] = useState(() => (keep() ? likeCache : null));
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const force = useRef(false);

  useEffect(() => {
    if (!current || !online) return;
    const forced = force.current;
    force.current = false;
    if (!forced && keep()) {
      setShown(likeCache);
      setError("");
      return;
    }
    let cancelled = false;
    const t = current;
    setShown(null);
    setError("");
    similarTo(t.artist, t.title, 30)
      .then((s) => {
        likeCache = { seed: songKey(t.title, t.artist), title: t.title, songs: s };
        if (!cancelled) setShown(likeCache);
      })
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, online, nonce]);

  const songs = shown?.songs ?? null;
  const other = !!shown && shown.seed !== seed;

  async function startRadio() {
    if (!current || !songs) return;
    const idx = await libraryIndex();
    const tracks = [current, ...songs.map((s) => toTrack(s, idx)).filter((t) => t.id !== current.id)];
    player.startRadio(tracks);
    player.setPanelTab("queue");
  }

  if (!online) return <div className="empty">Songs like this need the server.</div>;
  if (!current) return <div className="empty">Play something to see songs like it.</div>;
  return (
    <div className="likethis">
      <div className="likethis-head">
        <span className="hint">
          Like <b>{shown?.title ?? current.title}</b>
        </span>
        {other && (
          <button className="small" onClick={() => {
              force.current = true;
              setNonce((n) => n + 1);
            }} title="Replace this list with songs like the one playing">
            Like {current.title}
          </button>
        )}
        {radio ? (
          <button className="small" onClick={() => player.stopRadio()} title="Stop adding songs automatically">
            Radio on · stop
          </button>
        ) : (
          <button className="small primary" onClick={startRadio} disabled={!songs?.length} title="Play these, and keep adding more like the song playing">
            Start radio
          </button>
        )}
      </div>
      {error ? <div className="empty">{error}</div> : songs === null ? <div className="hint" style={{ padding: 12 }}>Finding songs like this…</div> : <OnlineList songs={songs} online={online} openMenu={openMenu} context={{ section: "home", scope: {}, search: "like-this", localOnly: false }} compact />}
    </div>
  );
}
