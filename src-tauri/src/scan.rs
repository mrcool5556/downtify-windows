//! Find library songs that are already in the music folder, in any layout,
//! and mark them as on this PC where they are. Nothing is moved, renamed or
//! copied, and the files are flagged so "Remove from this PC" only forgets
//! them.
//!
//! A file counts as a song when its name matches (the server's file name,
//! "Artist - Title", or the title in a folder named after the artist) and its
//! length is within two seconds of the song's, so a remix or live version is
//! not taken for the original. A file already at the server's own path is
//! taken as is.

use crate::{db, downloads, AppState};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};

const AUDIO: &[&str] = &["mp3", "m4a", "mp4", "flac", "opus", "ogg", "oga", "wav", "aac", "aiff", "aif", "ape", "wv", "mpc"];
const MAX_GAP_SECS: f64 = 2.0;

static RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
pub struct ScanResult {
    /// Songs newly marked as on this PC.
    pub found: usize,
    /// Audio files looked at.
    pub files: usize,
    /// Library songs still not on this PC.
    pub missing: usize,
}

pub fn scan(app: &AppHandle) -> Result<ScanResult, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("Already looking through the music folder".into());
    }
    // Cleared however the scan ends, a panic included.
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            RUNNING.store(false, Ordering::SeqCst);
        }
    }
    let _done = Done;
    run(app)
}

fn run(app: &AppHandle) -> Result<ScanResult, String> {
    let state = app.state::<AppState>();
    let root = PathBuf::from(&state.settings.lock().map_err(|e| e.to_string())?.music_dir);
    if !root.is_dir() {
        return Err(format!("Can't open the music folder {}", root.display()));
    }
    let (wants, mut used) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let used: HashSet<String> = db::local_files(&conn)?.into_iter().map(|(_, p)| p.to_lowercase()).collect();
        (db::tracks_not_local(&conn)?, used)
    };
    let (hits, files) = find(&root, &wants, &mut used);

    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        for (id, p) in &hits {
            let size = std::fs::metadata(p).map(|m| m.len() as i64).unwrap_or(0);
            db::set_found_file(&conn, id, &p.to_string_lossy(), size)?;
        }
    }
    for (id, p) in &hits {
        let _ = app.emit("download-done", serde_json::json!({ "track_id": id, "local_path": p.to_string_lossy() }));
    }
    Ok(ScanResult { found: hits.len(), files, missing: wants.len() - hits.len() })
}

type Want = db::MissingTrack;

/// Match songs to files under `root`. `used` holds lowercased paths that
/// already belong to a song. Returns (track id, file) pairs and the number
/// of audio files seen.
fn find(root: &Path, wants: &[Want], used: &mut HashSet<String>) -> (Vec<(String, PathBuf)>, usize) {
    // Index every audio file by its name variants.
    let mut index: HashMap<String, Vec<PathBuf>> = HashMap::new();
    let mut files = 0usize;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            let p = e.path();
            if ft.is_dir() {
                stack.push(p);
            } else if ft.is_file() && is_audio(&p) {
                files += 1;
                let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                for k in stem_keys(&stem) {
                    index.entry(k).or_default().push(p.clone());
                }
            }
        }
    }

    let mut lengths: HashMap<PathBuf, Option<f64>> = HashMap::new();
    let mut hits: Vec<(String, PathBuf)> = Vec::new();
    for (id, title, artist, duration, file) in wants {
        // The server's own layout: the same file a download would have made.
        if let Some(rel) = downloads::local_relative(file) {
            let p = root.join(rel);
            if p.is_file() && used.insert(lc(&p)) {
                hits.push((id.clone(), p));
                continue;
            }
        }
        if *duration <= 0.0 {
            continue;
        }
        let mut cands: Vec<&PathBuf> = Vec::new();
        for k in track_keys(file, title, artist) {
            if let Some(v) = index.get(&k) {
                cands.extend(v);
            }
        }
        // Just the title: only in a folder (or path) naming the artist.
        let fa = norm(first_artist(artist));
        if !fa.is_empty() {
            let needle = format!(" {fa} ");
            for k in variants(title) {
                if let Some(v) = index.get(&k) {
                    cands.extend(v.iter().filter(|p| format!(" {} ", norm(&p.to_string_lossy())).contains(&needle)));
                }
            }
        }
        cands.sort();
        cands.dedup();
        let mut best: Option<(f64, &PathBuf)> = None;
        let wanted = format!(" {} {} ", norm(title), norm(file));
        for p in cands {
            if used.contains(&lc(p)) || other_version(p, &wanted) {
                continue;
            }
            let len = *lengths.entry(p.clone()).or_insert_with(|| length_of(p));
            if let Some(len) = len {
                let gap = (len - duration).abs();
                if gap <= MAX_GAP_SECS && best.is_none_or(|(g, _)| gap < g) {
                    best = Some((gap, p));
                }
            }
        }
        if let Some((_, p)) = best {
            used.insert(lc(p));
            hits.push((id.clone(), p.clone()));
        }
    }
    (hits, files)
}

/// Words that mark a different recording than the plain song.
const VERSION_WORDS: &[&str] = &[
    "live", "acoustic", "remix", "mix", "instrumental", "demo", "karaoke", "cover", "unplugged", "orchestral", "piano", "rehearsal",
];

/// The file (or the album folder it sits in) is marked as a live,
/// acoustic, remix… version that the song is not.
fn other_version(p: &Path, wanted: &str) -> bool {
    let name = |x: Option<&std::ffi::OsStr>| x.map(|s| norm(&s.to_string_lossy())).unwrap_or_default();
    let words = format!("{} {}", name(p.file_stem()), name(p.parent().and_then(|d| d.file_name())));
    words
        .split(' ')
        .any(|w| VERSION_WORDS.contains(&w) && !wanted.contains(&format!(" {w} ")))
}

fn is_audio(p: &Path) -> bool {
    p.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .is_some_and(|e| AUDIO.contains(&e.as_str()))
}

fn lc(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}

/// Length in seconds, from the file's audio properties (tags not read).
fn length_of(p: &Path) -> Option<f64> {
    use lofty::file::AudioFile;
    let f = lofty::probe::Probe::open(p)
        .ok()?
        .options(lofty::config::ParseOptions::new().read_tags(false).read_cover_art(false))
        .read()
        .ok()?;
    let secs = f.properties().duration().as_secs_f64();
    (secs > 0.0).then_some(secs)
}

/// Lowercase letters and digits, everything else one space.
fn norm(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut space = false;
    for ch in s.chars().flat_map(char::to_lowercase) {
        if ch.is_alphanumeric() {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            out.push(ch);
        } else {
            space = true;
        }
    }
    out
}

/// Drop "(feat. …)", "[Remastered]" and similar bracketed parts.
fn strip_brackets(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut depth = 0i32;
    for ch in s.chars() {
        match ch {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = (depth - 1).max(0),
            c if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out
}

/// A name with and without its bracketed parts, normalised.
fn variants(s: &str) -> Vec<String> {
    let mut v = vec![norm(s), norm(&strip_brackets(s))];
    v.retain(|k| !k.is_empty());
    v.dedup();
    v
}

/// Keys a file is indexed under: its name, without brackets, and without a
/// leading track number ("01 - Title", "01. Title").
fn stem_keys(stem: &str) -> Vec<String> {
    let mut keys = variants(stem);
    let trimmed = stem.trim_start();
    let digits = trimmed.chars().take_while(|c| c.is_ascii_digit()).count();
    if (1..=3).contains(&digits) {
        let rest = trimmed[digits..].trim_start_matches([' ', '.', '-', '_']);
        if !rest.is_empty() && rest.len() < trimmed.len() - digits {
            keys.extend(variants(rest));
        }
    }
    keys.sort();
    keys.dedup();
    keys
}

fn first_artist(artist: &str) -> &str {
    let mut end = artist.len();
    for sep in [", ", " & ", " feat", " Feat", " ft.", " x ", " X ", "; ", " / "] {
        if let Some(i) = artist.find(sep) {
            end = end.min(i);
        }
    }
    artist[..end].trim()
}

/// Keys a song is looked up by: the server's file name and "Artist - Title".
fn track_keys(file: &str, title: &str, artist: &str) -> Vec<String> {
    let mut keys = Vec::new();
    if let Some(stem) = Path::new(&file.replace('\\', "/")).file_stem() {
        keys.extend(variants(&stem.to_string_lossy()));
    }
    for a in [artist, first_artist(artist)] {
        if !a.is_empty() && !title.is_empty() {
            keys.extend(variants(&format!("{a} - {title}")));
        }
    }
    keys.sort();
    keys.dedup();
    keys
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        assert_eq!(norm("2Pac - California Love!"), "2pac california love");
        assert_eq!(strip_brackets("Love (feat. X) [Live]"), "Love  ");
        assert_eq!(first_artist("2Pac, Roger Troutman & Dr. Dre"), "2Pac");
        assert!(stem_keys("01 - City Of Angels").contains(&"city of angels".to_string()));
        assert!(stem_keys("1999").contains(&"1999".to_string()));
        let k = track_keys("Music/24kGoldn/x/24kGoldn - CITY OF ANGELS.mp3", "CITY OF ANGELS", "24kGoldn");
        assert!(k.contains(&"24kgoldn city of angels".to_string()));
        assert!(other_version(Path::new("01 - Pardon Me (Acoustic).mp3"), " pardon me pardon me "));
        assert!(!other_version(Path::new("01. Here Without You (Acoustic).mp3"), " here without you acoustic x "));
        assert!(other_version(Path::new("Incubus/2001 - Unplugged/18 - Pardon Me.mp3"), " pardon me x "));
    }

    /// Dry run against a real folder and a copy of the library, writing
    /// nothing: DOWNTIFY_SCAN_DB=<copy.sqlite> DOWNTIFY_SCAN_ROOT=<folder>
    /// cargo test --lib dry_run -- --ignored --nocapture
    #[test]
    #[ignore]
    fn dry_run() {
        let db = std::env::var("DOWNTIFY_SCAN_DB").unwrap();
        let root = PathBuf::from(std::env::var("DOWNTIFY_SCAN_ROOT").unwrap());
        let conn = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let wants = db::tracks_not_local(&conn).unwrap();
        let mut used: HashSet<String> = db::local_files(&conn).unwrap().into_iter().map(|(_, p)| p.to_lowercase()).collect();
        let t = std::time::Instant::now();
        let (hits, files) = find(&root, &wants, &mut used);
        println!("files {files}, songs not on this PC {}, found {} in {:.1}s", wants.len(), hits.len(), t.elapsed().as_secs_f64());
        let by_id: HashMap<&str, &Want> = wants.iter().map(|w| (w.0.as_str(), w)).collect();
        for (id, p) in hits.iter().step_by((hits.len() / 25).max(1)) {
            let w = by_id[id.as_str()];
            println!("  {} - {}  ->  {}", w.2, w.1, p.display());
        }
    }
}
