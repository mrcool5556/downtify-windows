import { useEffect, useRef, useState } from "react";
import { PlaylistSummary, api, isEditable } from "../api";
import { nav } from "../nav";
import { LinkJob, cancelLink, hideLink, newPlaylist, setLike, setPlaylist, useLinkJobs } from "../linkDownload";

/** Full card for this long after it appears or after a choice, then a pill. */
const SHRINK_MS = 15_000;
/** A finished card stays this long, then goes away. */
const DONE_MS = 10_000;

/** The pasted-link cards (or pills) above the player bar, bottom right. */
export function LinkCards() {
  const list = useLinkJobs().filter((j) => !j.hidden);
  if (!list.length) return null;
  return (
    <div className="link-dock">
      <div className="link-stack">
        {list.map((j) => (
          <LinkCard key={j.id} job={j} />
        ))}
      </div>
    </div>
  );
}

function LinkCard({ job }: { job: LinkJob }) {
  const [open, setOpen] = useState(true);
  const [hover, setHover] = useState(false);
  const [poke, setPoke] = useState(0);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState("");

  const finished = job.phase === "finished" || job.phase === "failed";

  // Shrink to a pill once left alone (a choice restarts the clock).
  useEffect(() => {
    if (!open || hover || menu || confirm || finished) return;
    const t = setTimeout(() => setOpen(false), SHRINK_MS);
    return () => clearTimeout(t);
  }, [open, hover, menu, confirm, finished, poke]);

  // Finished: show it once more, then put it away.
  useEffect(() => {
    if (!finished || hover || menu) return;
    setOpen(true);
    const t = setTimeout(() => hideLink(job.id), DONE_MS);
    return () => clearTimeout(t);
  }, [finished, hover, menu, job.id]);

  const { done, failed, active } = job.progress;
  const fetched = job.queued;
  const pct = fetched ? Math.round(((done + failed) / Math.max(1, fetched - job.cancelled)) * 100) : 100;
  const what = `${job.source} ${job.kind}`;

  if (!open) {
    return (
      <button className="link-pill" onClick={() => setOpen(true)} title="Show the download">
        {job.cover ? <img src={job.cover} alt="" /> : <span className="link-pill-art">♫</span>}
        <span className="link-pill-name">{job.name || "Reading the link…"}</span>
        {job.phase === "running" && (
          <span className="link-pill-count">
            {done + failed}/{fetched - job.cancelled}
          </span>
        )}
        {job.phase === "running" && <span className="link-pill-bar" style={{ width: `${pct}%` }} />}
      </button>
    );
  }

  let status: string;
  if (job.phase === "reading") status = "Reading the link…";
  else if (job.phase === "sending") status = `Sending ${job.total} songs to the server…`;
  else if (job.phase === "failed") status = `Couldn't add it: ${job.error}`;
  else if (fetched === 0) status = `All ${job.total} songs are already in your library`;
  else {
    const parts: string[] = [];
    if (job.owned.length) parts.push(`${job.owned.length} already in your library`);
    if (job.phase === "running") {
      parts.push(`${done} of ${fetched - job.cancelled} downloaded on the server`);
      if (failed) parts.push(`${failed} failed`);
    } else {
      parts.push(`${done} downloaded`);
      if (failed) parts.push(`${failed} failed`);
      if (job.cancelled) parts.push(`${job.cancelled} cancelled`);
    }
    status = parts.join(" · ");
  }

  const ready = job.phase === "running" || job.phase === "finished";
  const target = [job.like ? "liking them" : "", job.playlist ? `adding them to "${job.playlist}"` : ""].filter(Boolean).join(" and ");

  return (
    <div className={`link-card ${job.phase}`} role="status" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="link-top">
        {job.cover ? <img className="added-art" src={job.cover} alt="" /> : <div className="added-art added-art-empty">♫</div>}
        <div className="added-text">
          <div className="added-head">
            {what}
            {job.total ? ` · ${job.total} songs` : ""}
          </div>
          <div className="added-title">{job.name || job.url}</div>
          {job.kind === "playlist" && fetched > 0 && ready && <div className="added-artist">Saving as playlist "{job.name}"</div>}
          {job.kind === "album" && job.subtitle && <div className="added-artist">{job.subtitle}</div>}
          <div className="added-artist">{status}</div>
        </div>
        {open && (job.phase === "running" || job.phase === "reading" || job.phase === "sending") && (
          <button className="icon added-close" onClick={() => setOpen(false)} title="Make it small (keeps downloading)">
            ▾
          </button>
        )}
      </div>
      {job.phase === "running" && (
        <div className="link-progress" title={`${done + failed} of ${fetched - job.cancelled}`}>
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      {target && <div className="link-target">{job.error && job.phase !== "failed" ? job.error : `As they arrive, the app is ${target}.`}</div>}
      {job.error && job.phase !== "failed" && /sign in/i.test(job.error) && (
        <button className="link small" onClick={() => nav.push({ section: "settings", scope: {}, search: "", tab: "server" })}>
          Open Settings → Server
        </button>
      )}
      {note && <div className="link-target">{note}</div>}
      {note && /sign in/i.test(note) && (
        <button className="link small" onClick={() => nav.push({ section: "settings", scope: {}, search: "", tab: "server" })}>
          Open Settings → Server
        </button>
      )}
      {ready && !confirm && (
        <div className="link-actions">
          <button
            className={`small ${job.like ? "on" : ""}`}
            onClick={() => {
              setLike(job.id, !job.like);
              setPoke((n) => n + 1);
            }}
            title={job.like ? "Stop liking new arrivals (songs already liked stay liked)" : "Like every song of this link"}
          >
            {job.like ? "♥ Liking" : "♡ Add to Liked"}
          </button>
          <PlaylistPicker
            job={job}
            open={menu}
            setOpen={setMenu}
            onPicked={() => setPoke((n) => n + 1)}
            onError={setNote}
          />
          <span className="link-gap" />
          {job.phase === "running" && active > 0 && (
            <button className="small danger ghost" onClick={() => setConfirm(true)}>
              Cancel
            </button>
          )}
        </div>
      )}
      {confirm && (
        <div className="link-actions">
          <span className="link-ask">Cancel the songs still waiting? Songs downloading now will finish.</span>
          <button
            className="small danger"
            onClick={async () => {
              setConfirm(false);
              setNote("Cancelling…");
              try {
                const n = await cancelLink(job.id);
                setNote(n ? `Cancelled ${n} song${n === 1 ? "" : "s"}.` : "Nothing was waiting any more.");
              } catch (e) {
                setNote(String(e).replace(/^Error: /, ""));
              }
            }}
          >
            Yes, cancel
          </button>
          <button className="small" onClick={() => setConfirm(false)}>
            Keep downloading
          </button>
        </div>
      )}
    </div>
  );
}

function PlaylistPicker({
  job,
  open,
  setOpen,
  onPicked,
  onError,
}: {
  job: LinkJob;
  open: boolean;
  setOpen: (on: boolean) => void;
  onPicked: () => void;
  onError: (s: string) => void;
}) {
  const [lists, setLists] = useState<PlaylistSummary[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api
      .listPlaylists()
      .then((all) => setLists(all.filter(isEditable).sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setLists([]));
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setNaming(null);
      }
    };
    window.addEventListener("mousedown", away);
    return () => window.removeEventListener("mousedown", away);
  }, [open, setOpen]);

  function pick(name: string | null) {
    setPlaylist(job.id, name);
    setOpen(false);
    setNaming(null);
    onPicked();
  }

  async function create() {
    const name = (naming ?? "").trim();
    if (!name) return;
    setOpen(false);
    setNaming(null);
    onError("");
    try {
      await newPlaylist(job.id, name);
      onPicked();
    } catch (e) {
      onError(String(e).replace(/^Error: /, ""));
    }
  }

  // The server already names its own playlist after the link.
  const suggested = job.kind === "playlist" ? `${job.name} (my copy)` : job.name;

  return (
    <div className="link-picker" ref={ref}>
      <button className={`small ${job.playlist ? "on" : ""}`} onClick={() => setOpen(!open)} title={job.playlist ? `Adding to "${job.playlist}"` : "Put every song in one of your playlists"}>
        {job.playlist ? `In "${job.playlist}"` : "Add to playlist"} ▾
      </button>
      {open && (
        <div className="link-menu" role="menu">
          {naming === null ? (
            <>
              <button role="menuitem" onClick={() => setNaming(suggested)}>
                New playlist…
              </button>
              {job.playlist && (
                <button role="menuitem" onClick={() => pick(null)}>
                  Stop adding to "{job.playlist}"
                </button>
              )}
              {lists.length > 0 && <div className="link-menu-sep" />}
              {lists.map((p) => (
                <button role="menuitem" key={p.name} className={p.name === job.playlist ? "on" : ""} onClick={() => pick(p.name)}>
                  {p.name}
                </button>
              ))}
            </>
          ) : (
            <div className="link-newpl">
              <input
                autoFocus
                value={naming}
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") create();
                  if (e.key === "Escape") setNaming(null);
                }}
              />
              <button className="small primary" onClick={create} disabled={!naming.trim()}>
                Create
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
