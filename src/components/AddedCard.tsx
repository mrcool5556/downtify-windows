import { useEffect, useRef, useState } from "react";
import { api, coverUrl, Track } from "../api";
import { player } from "../player/store";
import { nav } from "../nav";

/**
 * The card that pops up above the player bar once a pasted link has been
 * downloaded on the server: the song, with Play and View. It closes on its
 * own after 10 seconds (hovering keeps it open).
 */
export type Added =
  | { kind: "added" | "already"; track: Track }
  /** Downloaded, but not found in the library after the sync. */
  | { kind: "unknown"; name: string }
  /** The server is still working on it (the request ran out of time). */
  | { kind: "waiting" };

const SHOW_MS = 10_000;

export function AddedCard({ added, onClose }: { added: Added; onClose: () => void }) {
  const [hover, setHover] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    setLeaving(false);
  }, [added]);

  useEffect(() => {
    if (hover) return;
    const fade = setTimeout(() => setLeaving(true), SHOW_MS - 300);
    const t = setTimeout(() => closeRef.current(), SHOW_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(t);
      setLeaving(false);
    };
  }, [added, hover]);

  const track = "track" in added ? added.track : null;
  const heading =
    added.kind === "added"
      ? "Added to your library"
      : added.kind === "already"
        ? "Already in your library"
        : added.kind === "waiting"
          ? "Still downloading on the server"
          : "Downloaded on the server";

  async function view(t: Track) {
    onClose();
    if (t.album_id) {
      const albums = await api.listAlbums().catch(() => []);
      const a = albums.find((x) => x.album_id === t.album_id);
      if (a) {
        nav.push({ section: "albums", scope: { album: a } as Record<string, unknown>, search: "" });
        return;
      }
    }
    nav.push({ section: "search", scope: {}, search: t.title });
  }

  return (
    <div
      className={`added-card ${leaving ? "leaving" : ""}`}
      role="status"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {track ? (
        <img className="added-art" src={coverUrl(track.id, 150)} alt="" />
      ) : (
        <div className="added-art added-art-empty">♫</div>
      )}
      <div className="added-text">
        <div className="added-head">{heading}</div>
        {track ? (
          <>
            <div className="added-title">{track.title}</div>
            <div className="added-artist">{track.artist}</div>
          </>
        ) : added.kind === "unknown" ? (
          <div className="added-artist">{added.name} · press Sync if it doesn't show up</div>
        ) : (
          <div className="added-artist">It shows up after the next Sync.</div>
        )}
      </div>
      {track && (
        <div className="added-actions">
          <button
            className="small primary"
            onClick={() => {
              player.playList([track], 0, null);
              onClose();
            }}
          >
            Play
          </button>
          <button className="small" onClick={() => view(track)}>
            View
          </button>
        </div>
      )}
      <button className="icon added-close" onClick={onClose} title="Close">
        ✕
      </button>
    </div>
  );
}
