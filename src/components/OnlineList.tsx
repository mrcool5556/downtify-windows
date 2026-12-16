import { useEffect, useState } from "react";
import { Track, coverUrl, fmtDuration } from "../api";
import { usePlayer } from "../player/usePlayer";
import { OnlineSong, findInLibrary, libraryIndex, requestDownload, songArtist, toTrack, videoIdOf } from "../discover";
import { MenuItem } from "./ContextMenu";
import { player as playerSingleton } from "../player/store";
import { playerApi } from "../api";
import { likeBus } from "../likeBus";
import { saveAndLike, usePendingLike } from "../saveLike";

/**
 * Songs from outside the library. Double-click plays (full stream for
 * YouTube rows, a 30 s preview otherwise); the heart likes the song, and
 * for a song not in the library first asks the server to add it. Songs
 * already in the library say so and play your copy.
 */
export function OnlineList({
  songs,
  online,
  openMenu,
  context,
  compact,
}: {
  songs: OnlineSong[];
  online: boolean;
  openMenu: (e: React.MouseEvent, items: MenuItem[]) => void;
  context: { section: string; scope: Record<string, unknown>; search: string; localOnly: boolean };
  compact?: boolean;
}) {
  const { current, playing } = usePlayer();
  const [idx, setIdx] = useState<Map<string, Track> | null>(null);
  const [requested, setRequested] = useState<Record<number, "busy" | "done" | string>>({});

  useEffect(() => {
    libraryIndex().then(setIdx).catch(() => setIdx(new Map()));
  }, []);

  const tracks = songs.map((s) => toTrack(s, idx ?? undefined));
  const play = (i: number) => playerSingleton.playList(tracks, i, context);

  async function download(i: number) {
    setRequested((r) => ({ ...r, [i]: "busy" }));
    try {
      await requestDownload(songs[i]);
      setRequested((r) => ({ ...r, [i]: "done" }));
    } catch (e) {
      setRequested((r) => ({ ...r, [i]: String(e) }));
    }
  }

  function menu(i: number): MenuItem[] {
    const inLib = idx ? !!findInLibrary(idx, songs[i]) : false;
    return [
      { label: "Play", onClick: () => play(i) },
      { label: "Play next", onClick: () => playerSingleton.playNext([tracks[i]]) },
      { label: "Add to queue", onClick: () => playerSingleton.addToQueue([tracks[i]]) },
      { separator: true },
      { label: inLib ? "Already in your library" : "Add to library (download on server)", disabled: inLib || !online || requested[i] === "done", onClick: () => download(i) },
    ];
  }

  if (songs.length === 0) return <div className="empty">Nothing here.</div>;
  return (
    <table className={`tracks online ${compact ? "compact" : ""}`}>
      <tbody>
        {songs.map((s, i) => {
          const t = tracks[i];
          const inLib = !t.online;
          const isCurrent = current?.id === t.id;
          const full = inLib || !!videoIdOf(s);
          return (
            <tr
              key={`${t.id}-${i}`}
              className={`${isCurrent ? "current" : ""}`}
              onDoubleClick={() => play(i)}
              onContextMenu={(e) => openMenu(e, menu(i))}
              title={full ? "Double-click to play" : "Double-click to hear a 30-second preview"}
            >
              <td className="c-play">
                <button
                  className="icon rowplay"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isCurrent) playerSingleton.toggle();
                    else play(i);
                  }}
                >
                  {isCurrent && playing ? "⏸" : "▶"}
                </button>
              </td>
              <td className="c-art">
                <OnlineArt src={inLib ? (t.has_cover ? coverUrl(t.id, 150) : "") : s.cover_url || ""} />
              </td>
              <td className="c-title">
                {s.name}
                {inLib ? <span className="badge-in">in library</span> : !full ? <span className="badge-pre">preview</span> : null}
              </td>
              <td className="c-artist">{songArtist(s)}</td>
              <td className="c-dl">
                <RowHeart track={t} online={online} />
              </td>
              <td className="c-dur">{fmtDuration(Number(s.duration) || 0)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Like a song; one from outside the library is saved on the server first. */
export function RowHeart({ track, online }: { track: Track; online: boolean }) {
  const [liked, setLiked] = useState(track.liked);
  const pending = usePendingLike(track);
  useEffect(() => setLiked(track.liked), [track.id, track.liked]);
  useEffect(() => likeBus.on((id, on) => id === track.id && setLiked(on)), [track.id]);
  const saving = !!track.online && !!pending && pending.state !== "failed" && pending.state !== "liked";
  const on = track.online ? pending?.state === "liked" : liked;
  const title = !online
    ? "Likes need the server"
    : track.online
      ? pending?.state === "liked"
        ? "Saved to your library and liked"
        : pending?.state === "failed"
          ? `Couldn't save: ${pending.error}. Click to try again`
          : saving
            ? "Saving to your library; it will be liked when it arrives"
            : "Like: saves it to your library on the server"
      : liked
        ? "Unlike"
        : "Like";
  return (
    <button
      className={`icon heart ${on ? "on" : ""}`}
      disabled={!online || saving || (!!track.online && on)}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        if (track.online) {
          saveAndLike(track).catch(() => {});
          return;
        }
        playerApi
          .setLike(track.id, !liked)
          .then((v) => {
            setLiked(v);
            likeBus.emit(track.id, v);
          })
          .catch(() => {});
      }}
    >
      {saving ? <span className="heart-saving">♥</span> : on ? "♥" : "♡"}
    </button>
  );
}

/** A cover that falls back to the note when the link is missing or dead. */
function OnlineArt({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <div className="row-art">♫</div>;
  return <img className="row-art" src={src} alt="" loading="lazy" onError={() => setFailed(true)} />;
}
