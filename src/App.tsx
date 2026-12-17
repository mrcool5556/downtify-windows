import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, fmtAgo, fmtWhen, playerApi, Settings, ServerStatus, Summary } from "./api";
import { Setup } from "./views/Setup";
import { Library } from "./views/Library";
import { SettingsView } from "./views/SettingsView";
import { PlayerBar } from "./components/PlayerBar";
import { QueuePanel } from "./components/QueuePanel";
import { ShortcutsOverlay } from "./components/ShortcutsOverlay";
import { player } from "./player/store";
import { usePlayer } from "./player/usePlayer";
import { likeBus } from "./likeBus";
import { localBus } from "./downloads";
import { adoptLibraryCopies, hasWaiting, newestWaiting, resolvePendingLikes, saveAndLike } from "./saveLike";
import { invalidateLibraryIndex } from "./discover";
import { nav, useNav } from "./nav";
import { ThemeToggle, setMiniActive, useLayout } from "./layout";
import { WindowControls } from "./components/WindowControls";
import { ChevronLeftIcon, ChevronRightIcon } from "./components/Icons";
import { MiniPlayer } from "./components/MiniPlayer";
import { Added, AddedCard } from "./components/AddedCard";
import { LinkCards } from "./components/LinkCard";
import { applyLinkTargets, collectionLink, linkTargetsWaiting, startLink } from "./linkDownload";
import type { Track } from "./api";

const LIST_SECTIONS = new Set(["tracks", "albums", "playlists", "search"]);

function looksLikeLink(s: string) {
  return /^https?:\/\/\S+$/i.test(s.trim());
}

/** The library song stored in *file* (what the server answers a download with). */
const trackForFile = (file: string): Promise<Track | null> => api.trackForFile(file).catch(() => null);

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string>("");
  const [added, setAdded] = useState<Added | null>(null);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [shortcuts, setShortcuts] = useState(false);
  const { queueOpen, current, playing, shuffle, repeat } = usePlayer();
  const { view, canBack, canForward } = useNav();
  const layout = useLayout();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await api.librarySummary());
    } catch {
      /* no library yet */
    }
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      setStatus(await api.serverStatus());
    } catch (e) {
      setStatus({ online: false, paired: true, detail: String(e), user: null });
    }
  }, []);

  // One sync at a time: a call while one runs waits for that one.
  // `quiet` (background checks) keeps any message on screen and only
  // reloads the lists when the sync changed something.
  const syncRun = useRef<Promise<void> | null>(null);
  const sync = useCallback(
    (refresh = false, quiet = false): Promise<void> => {
      // A full resync asked for mid-sync runs after it; anything else shares it.
      if (syncRun.current) return refresh ? syncRun.current.then(() => sync(true, quiet)) : syncRun.current;
      const run = (async () => {
        setSyncing(true);
        if (!quiet) setNotice("");
        try {
          const r = await api.syncLibrary(refresh);
          setSummary(r.summary);
          const changed = r.full || r.upserted + r.deleted > 0;
          if (!quiet || changed) setLibraryVersion((v) => v + 1);
          invalidateLibraryIndex();
          resolvePendingLikes()
            .then((n) => n && setNotice(`Saved and liked ${n} song${n === 1 ? "" : "s"}`))
            .catch(() => {})
            .then(() => adoptLibraryCopies())
            .catch(() => {})
            .then(() => applyLinkTargets())
            .catch(() => {});
          if (r.full) setNotice(`Full sync: ${r.summary.tracks} tracks, ${r.playlists} playlists`);
          else if (r.upserted + r.deleted > 0) setNotice(`Synced: ${r.upserted} updated, ${r.deleted} removed`);
          setStatus((s) => (s ? { ...s, online: true } : s));
        } catch (e) {
          if (!quiet) setNotice(`Sync failed: ${e}`);
          await checkStatus();
        } finally {
          setSyncing(false);
          syncRun.current = null;
        }
      })();
      syncRun.current = run;
      return run;
    },
    [checkStatus],
  );

  // Boot: load settings; if paired, show the local library at once and
  // restore the player, then probe the server and sync in the background.
  useEffect(() => {
    (async () => {
      const s = await api.getSettings();
      setSettings(s);
      if (s.paired) {
        await refreshSummary();
        player.restore();
        await checkStatus();
      }
    })();
  }, [refreshSummary, checkStatus]);

  useEffect(() => {
    if (settings?.paired && status?.online) {
      sync(false);
      playerApi.flushListens().catch(() => {});
    }
    // only when we first learn the server is online
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.paired, status?.online]);

  useEffect(() => localBus.on(() => refreshSummary()), [refreshSummary]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!settings?.paired) return;
    const t = setInterval(checkStatus, 30_000);
    return () => clearInterval(t);
  }, [settings?.paired, checkStatus]);

  // The search box mirrors the current list view's filter.
  useEffect(() => {
    if (LIST_SECTIONS.has(view.section)) setQuery(view.search);
    else if (!looksLikeLink(query)) setQuery("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  /** Is the current page a list the box can filter as you type? */
  function filtersHere(): boolean {
    if (view.section === "tracks" || view.section === "search") return true;
    return LIST_SECTIONS.has(view.section) && ("album" in view.scope || "playlist" in view.scope);
  }

  // Typing filters the list you're in; elsewhere it waits for Enter.
  function onQuery(q: string) {
    setQuery(q);
    if (looksLikeLink(q)) return;
    if (filtersHere()) nav.replace({ ...view, search: q });
  }

  // Enter: a pasted link goes to the server; anything else searches the whole library.
  async function onSearchEnter() {
    if (!looksLikeLink(query)) {
      const q = query.trim();
      if (!q) return;
      if (view.section === "search") nav.replace({ ...view, search: q });
      else nav.push({ section: "search", scope: {}, search: q });
      return;
    }
    const url = query.trim();
    // A playlist or album: the server downloads all of it; a card shows how
    // it goes (and any error, after which the link comes back to the box).
    if (collectionLink(url)) {
      setQuery("");
      startLink(url).catch(() => setQuery((q) => q || url));
      return;
    }
    const started = Date.now() / 1000;
    setQuery("");
    setNotice("Downloading on the server…");
    let file: unknown;
    try {
      file = await invoke("request_download", { url });
    } catch (e) {
      setNotice(`Server refused the link: ${e}`);
      // Give the link back so it can be fixed or sent again (unless something
      // else was typed meanwhile).
      setQuery((q) => q || url);
      return;
    }
    // Not refusals, so the command says them as a status (see request_download).
    const clientStatus = file && typeof file === "object" ? (file as { client_status?: unknown }).client_status : undefined;
    if (clientStatus === "still_working") {
      // The server answers only once the download is done; a slow one runs
      // past the request's time limit but still finishes.
      setNotice("");
      setAdded({ kind: "waiting" });
      return;
    }
    if (clientStatus === "unreachable") {
      setNotice("Couldn't reach the server – the link wasn't sent.");
      setQuery((q) => q || url);
      return;
    }
    setNotice("");
    // The server says so itself when the song was already in the library
    // (asked with skip_if_in_library); otherwise it answers with the file.
    const owned = !!file && typeof file === "object" && (file as { status?: unknown }).status === "already_in_library";
    if (owned) file = (file as { filename?: unknown }).filename;
    if (typeof file !== "string" || !file) {
      setAdded({ kind: "waiting" });
      return;
    }
    let track = await trackForFile(file);
    if (!track) {
      await sync(false);
      track = await trackForFile(file);
    }
    // Older servers don't say. A sync during a long download may already have
    // brought the new song in, so "already there" is judged by when the server
    // added it, not by whether this PC had it yet (30 s of slack for clocks).
    const already = owned || (!!track && track.added > 0 && track.added < started - 30);
    setAdded(track ? { kind: already ? "already" : "added", track } : { kind: "unknown", name: file.split(/[\\/]/).pop() || file });
  }

  const online = !!status?.online;

  const setMini = useCallback((on: boolean) => {
    invoke<Settings>("set_mini", { on }).then(setSettings).catch(() => {});
  }, []);

  // Keyboard shortcuts.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.ctrlKey && (e.key.toLowerCase() === "f" || e.key.toLowerCase() === "k")) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setMini(!(settings?.mini ?? false));
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        nav.back();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        nav.forward();
        return;
      }
      if (typing && !(el instanceof HTMLInputElement && el.type === "range")) {
        if (e.key === "Escape" && el === searchRef.current) searchRef.current?.blur();
        return;
      }
      if (e.key === "?") {
        setShortcuts((s) => !s);
      } else if (e.key === " ") {
        e.preventDefault();
        // A focused button would also fire on the key-up; drop focus first.
        if (el && el.tagName === "BUTTON") el.blur();
        player.toggle();
      } else if (e.key === "ArrowLeft" && e.ctrlKey) {
        e.preventDefault();
        player.previous();
      } else if (e.key === "ArrowRight" && e.ctrlKey) {
        e.preventDefault();
        player.next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        player.seekBy(-5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        player.seekBy(5);
      } else if (e.ctrlKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        const t = player.getSnapshot().current;
        if (t && online) {
          if (t.online) saveAndLike(t).catch(() => {});
          else playerApi.setLike(t.id, !t.liked).then((liked) => likeBus.emit(t.id, liked)).catch(() => {});
        }
      }
    }
    // Mouse side buttons: ours, never the webview's own history.
    function onMouse(e: MouseEvent) {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === "mouseup") {
          if (e.button === 3) nav.back();
          else nav.forward();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouse, true);
    window.addEventListener("mouseup", onMouse, true);
    window.addEventListener("auxclick", onMouse, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouse, true);
      window.removeEventListener("mouseup", onMouse, true);
      window.removeEventListener("auxclick", onMouse, true);
    };
  }, [online, settings?.mini, setMini]);

  // Safety net: if the webview ever navigates its own history, stay put.
  useEffect(() => {
    history.pushState(null, "", location.href);
    const onPop = () => history.pushState(null, "", location.href);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Only the mini needs a see-through window; the full one paints solid.
  useEffect(() => {
    document.documentElement.toggleAttribute("data-mini", !!settings?.mini);
    setMiniActive(!!settings?.mini);
  }, [settings?.mini]);

  // A heart on an online song asks for a sync once the server has it. While
  // saves are still waiting, look again every 10 s for the first 3 minutes
  // (the server is usually done by then), then every minute.
  const lastWaitSync = useRef(0);
  useEffect(() => {
    const onReq = () => {
      lastWaitSync.current = Date.now();
      sync(false, true);
    };
    window.addEventListener("downtify-sync-request", onReq);
    const t = setInterval(() => {
      const hearts = hasWaiting();
      if (!(hearts || linkTargetsWaiting()) || !status?.online || syncRun.current) return;
      const now = Date.now();
      // Songs from a pasted link: once a minute is plenty.
      const every = hearts && now - newestWaiting() < 180_000 ? 10_000 : 60_000;
      if (now - lastWaitSync.current < every) return;
      lastWaitSync.current = now;
      sync(false, true);
    }, 5_000);
    return () => {
      window.removeEventListener("downtify-sync-request", onReq);
      clearInterval(t);
    };
  }, [sync, status?.online]);

  // The tray menu mirrors the player.
  useEffect(() => {
    invoke("update_tray", {
      state: {
        title: current?.title ?? "",
        artist: current?.artist ?? "",
        has_track: !!current,
        playing,
        liked: !!current?.liked,
        shuffle,
        repeat,
        mini: !!settings?.mini,
        online,
      },
    }).catch(() => {});
  }, [current?.id, current?.title, current?.artist, current?.liked, playing, shuffle, repeat, settings?.mini, online]);

  // Tray actions that aren't plain playback keys.
  useEffect(() => {
    let un: (() => void) | undefined;
    listen<string>("tray-action", (e) => {
      const a = e.payload;
      const t = player.getSnapshot().current;
      if (a === "like" && t) {
        if (t.online) saveAndLike(t).catch(() => {});
        else playerApi.setLike(t.id, !t.liked).then((liked) => likeBus.emit(t.id, liked)).catch(() => {});
      }
      else if (a === "shuffle") player.setShuffle(player.getSnapshot().shuffle ? "off" : "on");
      else if (a === "repeat-off") player.setRepeat("off");
      else if (a === "repeat-all") player.setRepeat("all");
      else if (a === "repeat-one") player.setRepeat("one");
      else if (a === "mini") setMini(true);
      else if (a === "full") setMini(false);
      else if (a === "settings") {
        setMini(false);
        nav.push({ section: "settings", scope: {}, search: "", tab: "general" });
      }
    }).then((u) => (un = u));
    return () => un?.();
  }, [setMini]);

  // Window title and tray tooltip follow the song.
  useEffect(() => {
    const text = current ? `${current.title} — ${current.artist}` : "";
    document.title = current ? `${text} · Downtify` : "Downtify";
    invoke("set_tray_tooltip", { text }).catch(() => {});
  }, [current?.id, current?.title, current?.artist]);

  if (!settings) return <div className="boot">Loading…</div>;

  if (!settings.paired) {
    return (
      <Setup
        onPaired={(s) => {
          setSettings(s);
          setStatus({ online: true, paired: true, detail: "", user: { username: s.username } });
        }}
      />
    );
  }

  const unpairedRemotely = status && status.online && !status.paired;
  const isLink = looksLikeLink(query);

  if (settings.mini) {
    return <MiniPlayer settings={settings} online={online} onSettings={setSettings} onRestoreFull={() => setMini(false)} />;
  }

  return (
    <div className={`shell ${layout.sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      {/* The whole bar drags the window, and double-clicking it maximizes or
          restores (Tauri does both; buttons and the search box are left out).
          No double-click handler of our own: it would toggle a second time. */}
      <header className="topbar" data-tauri-drag-region="deep">
        <div className="topleft">
          <div className="brand">
            <span className="logo" aria-hidden>
              ♫
            </span>
            <span className="lbl">Downtify</span>
            {settings.server_name && settings.server_name.toLowerCase() !== "downtify" && <span className="server-name lbl">{settings.server_name}</span>}
          </div>
          <div className="histnav">
            <button className="icon" disabled={!canBack} onClick={() => nav.back()} title="Back (Alt+←)">
              <ChevronLeftIcon />
            </button>
            <button className="icon" disabled={!canForward} onClick={() => nav.forward()} title="Forward (Alt+→)">
              <ChevronRightIcon />
            </button>
          </div>
        </div>
        <div className={`searchbox ${isLink ? "link" : ""}`} data-tauri-drag-region="false">
          <span className="searchbox-icon" aria-hidden>
            ⌕
          </span>
          <input
            ref={searchRef}
            placeholder={
              filtersHere()
                ? "Filter this list · Enter searches everything"
                : online
                  ? "Search everything (Enter), or paste a Spotify or YouTube Music link"
                  : "Search everything (Enter)"
            }
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSearchEnter()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
          />
          {isLink ? (
            <button className="small primary" onClick={onSearchEnter} disabled={!online} title="Ask the server to download this">
              Download
            </button>
          ) : query ? (
            <button className="icon" onClick={() => onQuery("")} title="Clear">
              ✕
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>
        <div className="topbar-right">
          <button className="icon" onClick={() => setShortcuts(true)} title="Keyboard shortcuts (?)">
            ⌨
          </button>
          <ThemeToggle />
          <div className="status">
            <button className="ghost syncbtn" disabled={!online || syncing} onClick={() => sync(false)} title={summary?.last_sync ? `Last synced ${fmtWhen(summary.last_sync)}` : "Never synced"}>
              <span>{syncing ? "Syncing…" : "Sync"}</span>
              <small>{summary?.last_sync ? fmtAgo(summary.last_sync) : "never"}</small>
            </button>
          </div>
          <WindowControls />
        </div>
      </header>

      {unpairedRemotely && (
        <div className="banner warn">
          This PC was unpaired on the server. Your downloaded files still play.{" "}
          <button className="link" onClick={() => nav.push({ section: "settings", scope: {}, search: "", tab: "server" })}>
            Pair again
          </button>
        </div>
      )}
      {!online && status && <div className="banner muted">Server unreachable ({status.detail || "offline"}). Showing your local library; downloaded tracks play as normal.</div>}
      {/* Sync and save messages: the same floating pop-up the lists use, above the player bar. */}
      {notice && (
        <div className="toast float" role="status" style={{ bottom: (document.querySelector(".playerbar")?.getBoundingClientRect().height ?? 80) + 12 }}>
          {notice}
        </div>
      )}

      <main className="content">
        <Library
          online={online}
          summary={summary}
          version={libraryVersion}
          username={settings.username}
          renderSettings={(tab, setTab) => (
            <SettingsView
              tab={tab}
              setTab={setTab}
              settings={settings}
              summary={summary}
              onSettings={setSettings}
              onResync={() => sync(true)}
              onUnpaired={(s) => {
                setSettings(s);
                setSummary(null);
                setStatus(null);
              }}
            />
          )}
        />
        {queueOpen && <QueuePanel online={online} />}
      </main>

      {added && (
        <div className="added-dock">
          <AddedCard added={added} onClose={() => setAdded(null)} />
        </div>
      )}
      <LinkCards />
      <PlayerBar online={online} onReveal={() => player.reveal()} onMini={() => setMini(true)} />
      {shortcuts && <ShortcutsOverlay onClose={() => setShortcuts(false)} />}
    </div>
  );
}
