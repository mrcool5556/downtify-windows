import { useEffect, useMemo, useRef, useState } from "react";
import { Track, api } from "../api";
import { clearFinished, downloadsApi, fmtBytes, localBus, useDownloads } from "../downloads";

export type RowMark = (t: Track) => { className: string; pct?: number } | undefined;

/**
 * Downloads: one song list. Songs still downloading sit at the top with a progress bar
 * across the row; songs that just finished stay highlighted until "Clear finished".
 * Failed downloads (and any song not in the library index) keep a small list above.
 */
export function Downloads({ renderTable }: { renderTable: (tracks: Track[], rowMark: RowMark) => JSX.Element }) {
  const all = useDownloads();
  const [local, setLocal] = useState<Track[]>([]);
  // Rows for songs not on this PC yet, kept once loaded so a row never blinks out while its
  // state changes (queued -> downloading -> done -> listed as on this PC).
  const [known, setKnown] = useState<Map<string, Track>>(new Map());
  // Songs the library index doesn't have (no row possible); they stay in the small list.
  const [unknown, setUnknown] = useState<Set<string>>(new Set());

  const load = () => api.listTracks({ local_only: true, limit: 10000 }).then(setLocal).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  // A download landing (or a sync since) may have brought in songs we couldn't find before: look again.
  useEffect(
    () =>
      localBus.on(() => {
        load();
        setUnknown((u) => (u.size ? new Set() : u));
      }),
    [],
  );

  const active = all.filter((p) => p.status === "downloading");
  const queued = all.filter((p) => p.status === "queued");
  const failed = all.filter((p) => p.status === "error");
  const finished = all.filter((p) => p.status === "done" || p.status === "cancelled");

  // Load rows for songs we haven't seen yet. Nothing shows for them until they arrive (no flash).
  const needKey = all
    .filter((p) => p.status !== "error" && p.status !== "cancelled" && !known.has(p.track_id) && !unknown.has(p.track_id))
    .map((p) => p.track_id)
    .join("\n");
  useEffect(() => {
    const ids = needKey ? needKey.split("\n") : [];
    if (!ids.length) return;
    let live = true;
    api
      .tracksByIds(ids)
      .then((list) => {
        if (!live) return;
        setKnown((m) => {
          const next = new Map(m);
          for (const t of list) next.set(t.id, t);
          return next;
        });
        const got = new Set(list.map((t) => t.id));
        const missingIds = ids.filter((id) => !got.has(id));
        if (missingIds.length) setUnknown((u) => new Set([...u, ...missingIds]));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [needKey]);

  const byId = useMemo(() => new Map(all.map((p) => [p.track_id, p])), [all]);
  // The order songs finished in while this page was open, so the newest sits on top.
  const finishOrder = useRef<Map<string, number> | null>(null);
  if (finishOrder.current === null) finishOrder.current = new Map(all.filter((p) => p.status === "done").map((p) => [p.track_id, 0]));
  for (const p of all) if (p.status === "done" && !finishOrder.current.has(p.track_id)) finishOrder.current.set(p.track_id, finishOrder.current.size + 1);
  const finishedAt = (id: string) => finishOrder.current!.get(id) ?? 0;
  const rows = useMemo(() => {
    const localIds = new Set(local.map((t) => t.id));
    const rowOf = (id: string) => (localIds.has(id) ? undefined : known.get(id));
    const coming = [...active, ...queued].map((p) => rowOf(p.track_id)).filter((t): t is Track => !!t);
    // Just finished: those already listed as on this PC, plus any the list hasn't caught up with yet.
    const doneIds = all.filter((p) => p.status === "done").map((p) => p.track_id);
    const catching = doneIds.map(rowOf).filter((t): t is Track => !!t);
    const justDone = [...catching, ...local.filter((t) => byId.get(t.id)?.status === "done")].sort((a, b) => finishedAt(b.id) - finishedAt(a.id));
    const rest = local.filter((t) => byId.get(t.id)?.status !== "done");
    return [...coming, ...justDone, ...rest];
  }, [local, known, all, active, queued, byId]);
  const rowMark: RowMark = (t) => {
    const p = byId.get(t.id);
    if (!p) return undefined;
    if (p.status === "downloading") return { className: "dlmark dlmark-active", pct: p.total > 0 ? Math.min(100, (p.received / p.total) * 100) : 0 };
    if (p.status === "queued") return { className: "dlmark dlmark-queued", pct: 0 };
    if (p.status === "done") return { className: "dlmark dlmark-done" };
    return undefined;
  };
  // The small list: failures, and songs the library index has no row for.
  const listed = all.filter((p) => p.status === "error" || ((p.status === "downloading" || p.status === "queued") && unknown.has(p.track_id)));

  return (
    <div className="downloads">
      {listed.length > 0 && (
        <>
          <h3>
            {failed.length === listed.length ? "Failed" : "Missing from this PC"}
            <small>{failed.length ? `${failed.length} failed` : ""}</small>
          </h3>
          <ul className="dl-list missing">
            {listed.map((p) => {
              const pct = p.total > 0 ? (p.received / p.total) * 100 : 0;
              return (
                <li key={p.track_id} className={p.status}>
                  <div className="dl-row">
                    <div className="dl-meta">
                      <span className="dl-title">{p.title || p.track_id}</span>
                      <span className="dl-sub">{p.status === "error" ? p.error : p.artist}</span>
                    </div>
                    <span className="dl-state">
                      {p.status === "queued"
                        ? "Queued"
                        : p.status === "error"
                          ? "Failed"
                          : p.total
                            ? `${fmtBytes(p.received)} / ${fmtBytes(p.total)}`
                            : fmtBytes(p.received)}
                    </span>
                    {p.status === "error" ? (
                      <button className="small" onClick={() => downloadsApi.download([p.track_id]).catch(() => {})}>
                        Retry
                      </button>
                    ) : (
                      <button className="icon" title="Cancel" onClick={() => downloadsApi.cancel(p.track_id).catch(() => {})}>
                        ✕
                      </button>
                    )}
                  </div>
                  {p.status !== "error" && (
                    <div className="dl-bar">
                      <div className="dl-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <h3>
        On this PC
        <small>
          {local.length} {local.length === 1 ? "song" : "songs"}
          {active.length + queued.length > 0 && ` · ${active.length} downloading · ${queued.length} queued`}
        </small>
        {/* Both buttons keep their place (hidden, not removed) so nothing slides while downloads run. */}
        <span className="dl-head-btns">
          <button
            className="small ghost"
            style={{ visibility: active.length + queued.length > 0 ? "visible" : "hidden" }}
            onClick={() => {
              for (const p of [...queued, ...active]) downloadsApi.cancel(p.track_id).catch(() => {});
            }}
          >
            Cancel all
          </button>
          <button
            className="small ghost dl-clear"
            style={{ visibility: finished.length > 0 ? "visible" : "hidden" }}
            onClick={clearFinished}
            title="Clear the finished entries from the activity list"
          >
            Clear finished ({finished.length})
          </button>
        </span>
      </h3>
      {rows.length === 0 && listed.length === 0 ? (
        <div className="empty">Nothing downloaded yet. Use the download icon on a song, or right-click a playlist and choose "Sync to this PC".</div>
      ) : (
        renderTable(rows, rowMark)
      )}
    </div>
  );
}
