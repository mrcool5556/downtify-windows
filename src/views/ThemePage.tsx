import { Children, Fragment, cloneElement, isValidElement, useState, type ReactElement, type ReactNode } from "react";
import { ButtonShape, GROUPS, GroupKey, GroupStyle, LayoutPrefs, RowStyle, ShowKey, applyMix, applyMixToMini, currentMix, setLayout, useLayout } from "../layout";
import { ASPECTS, AspectKey, Aspects, BUTTON_STYLES, ControlStyle, MINI_ASPECTS, MINI_EXTRA_SURFACES, MINI_SURFACES, PRESETS, THEMES, ThemeId, ThemeInfo, sameMix, themeById } from "../themes";
import { invoke } from "@tauri-apps/api/core";
import { Settings } from "../api";
import { SampleKind, StyleSample } from "../components/StyleSample";

/** Settings → Theme: colour theme cards, control style, and the mini player's own look. */
export function ThemePage({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const p = useLayout();

  return (
    <>
      <section className="card">
        <h2>Colour theme</h2>
        <p className="hint">Click a theme to use it. Your dark side and your light side each keep their own style; the sun and moon button in the top bar (marked on each side) swaps between them.</p>
        <div className="theme-cols">
          {(["dark", "light"] as const).map((tone) => (
            <div key={tone} className="theme-col">
              <h3 className="theme-col-head">
                {tone === "dark" ? "☾ Dark themes" : "☀ Light themes"}
              </h3>
              <div className="theme-grid">
                {THEMES.filter((t) => t.tone === tone).map((t) => (
                  <ThemeCard
                    key={t.id}
                    t={t}
                    selected={p.theme === t.id}
                    sideDefault={(tone === "dark" ? p.darkPick : p.lightPick) === t.id ? tone : undefined}
                    heavy={p.controlStyle === "heavy"}
                    onPick={() => setLayout({ theme: t.id })}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="setting-row tight">
          <span className="hint">
            Sun/moon switches between your dark look (<b>{lookSummary(p.darkPick, p.toneLooks.dark)}</b>) and your light look (<b>{lookSummary(p.lightPick, p.toneLooks.light)}</b>). Each remembers its own style: whatever you set while on a dark theme stays with dark, and the same for light.
          </span>
        </div>
      </section>

      <Presets p={p} />

      <section className="card">
        <h2>Style</h2>
        <p className="hint">Each part of the look is picked on its own, so you can mix them freely. "As the theme" keeps the colour theme's own look.</p>
        {STYLE_ORDER.filter((k) => (k === "lip" || k === "lipshadow" ? usesLip(p.controlStyle, p.advanced) : true)).map((k) =>
          k === "style" ? (
            <Fragment key={k}>
              <div className="setting-row mix-row">
                <span>Buttons</span>
                <TileGroup label="Buttons">
                  {BUTTON_STYLES.map(([v, label, tip]) => (
                    <StyleTile key={v} label={label} tip={tip} on={p.controlStyle === v} onPick={() => setLayout({ controlStyle: v })}>
                      <Sample p={p} k="style" v={v} />
                    </StyleTile>
                  ))}
                </TileGroup>
              </div>
              <PinnedNote p={p} what="Buttons" />
            </Fragment>
          ) : (
            <AspectRow key={k} k={k} p={p} value={p.look[k]} onChange={(v) => setLayout({ look: { ...p.look, [k]: v } as Aspects })} />
          ),
        )}
        {mixNote(p.look, p.controlStyle) && <p className="hint mix-note">Heads up: {mixNote(p.look, p.controlStyle)}</p>}
      </section>

      <section className="card">
        <h2>Window</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.window_shadow}
            onChange={(e) => invoke<Settings>("set_window_shadow", { mini: false, on: e.target.checked }).then(onSettings).catch(() => {})}
          />
          Shadow around the window
        </label>
      </section>

      <details className="card adv">
        <summary>
          <h2>Advanced</h2>
          <small className="hint">Style and show each part of the player on its own</small>
        </summary>
        <p className="hint">"Follow" uses the Buttons choice in Style above (or the mini player's own, in the mini). Pick another style to give just that part its own look.</p>
        {GROUPS.map((g) => (
          <div key={g.key} className="setting-row mix-row">
            <span>{g.label}</span>
            <TileGroup label={g.label}>
              {(
                [
                  ["follow", "Follow", "Same as the Buttons choice in Style"],
                  // Sliders only come flat or lipped; the other styles are for keys.
                  ...BUTTON_STYLES.filter(([v]) => g.key !== "sliders" || v === "modern" || v === "heavy"),
                ] as [GroupStyle, string, string][]
              ).map(([v, label, tip]) => (
                <StyleTile key={v} label={label} tip={tip} on={p.advanced[g.key] === v} onPick={() => setLayout({ advanced: { ...p.advanced, [g.key as GroupKey]: v } })}>
                  <StyleSample kind={GROUP_KIND[g.key]} attrs={sampleAttrs(p, { ["s-" + g.key]: v === "follow" ? p.controlStyle : v })} />
                </StyleTile>
              ))}
            </TileGroup>
          </div>
        ))}
        <h3 className="adv-sub">Shape and selection</h3>
        <div className="setting-row">
          <span>Player key shape</span>
          <TileGroup label="Player key shape">
            {(
              [
                ["default", "Default"],
                ["round", "Round"],
                ["square", "Square"],
              ] as [ButtonShape, string][]
            ).map(([v, label]) => (
              <StyleTile key={v} label={label} on={p.shape === v} onPick={() => setLayout({ shape: v })}>
                <StyleSample kind="keys" attrs={sampleAttrs(p, { shape: v })} />
              </StyleTile>
            ))}
          </TileGroup>
        </div>
        <div className="setting-row">
          <span>Selected songs and playlists</span>
          <TileGroup label="Selected rows">
            {(
              [
                ["simple", "Simple"],
                ["highlight", "Highlighted"],
              ] as [RowStyle, string][]
            ).map(([v, label]) => (
              <StyleTile key={v} label={label} on={p.rows === v} onPick={() => setLayout({ rows: v })}>
                <StyleSample kind="rows" attrs={sampleAttrs(p, { rows: v })} />
              </StyleTile>
            ))}
          </TileGroup>
        </div>
        <p className="hint">Player key shape is for the round player keys only (Corners in Style covers panels, cards and text buttons). Default keeps each style's own: a round play key when Flat, square keys when Lipped. Highlighted adds an accent bar and tint to selected rows, pressed in when the buttons are Lipped.</p>

        <h3 className="adv-sub">Show</h3>
        <p className="hint">Turned off, an item is hidden in both the full window and the mini. The mini also hides items on its own when it gets narrow; they stay in its right-click menu.</p>
        {(
          [
            ["toggles", "Shuffle and repeat"],
            ["volume", "Volume slider"],
            ["download", "Download button"],
            ["heart", "Heart (like)"],
          ] as [ShowKey, string][]
        ).map(([key, label]) => (
          <label key={key} className="check">
            <input type="checkbox" checked={p.show[key]} onChange={(e) => setLayout({ show: { ...p.show, [key]: e.target.checked } })} />
            {label}
          </label>
        ))}
      </details>

      <section className="card">
        <h2>Mini player</h2>
        <p className="hint">The mini player can look different from the main window. Anything left on "Same as main window" follows it.</p>
        <div className="setting-row">
          <span>Copy a look</span>
          <select
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__main") setLayout({ miniTheme: "", miniStyle: "", miniLook: {} });
              else {
                const m = PRESETS.find((x) => `p:${x.name}` === v)?.mix ?? p.mixes.find((x) => `m:${x.name}` === v)?.mix;
                if (m) applyMixToMini(m);
              }
            }}
          >
            <option value="">Pick a preset or mix…</option>
            <option value="__main">Match the main window</option>
            <optgroup label="Presets">
              {PRESETS.map((x) => (
                <option key={x.name} value={`p:${x.name}`}>
                  {x.name}
                </option>
              ))}
            </optgroup>
            {p.mixes.length > 0 && (
              <optgroup label="My mixes">
                {p.mixes.map((x) => (
                  <option key={x.name} value={`m:${x.name}`}>
                    {x.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div className="setting-row mix-row">
          <span>Theme</span>
          <TileGroup label="Mini player theme">
            {([["", "Same as main"], ...THEMES.map((t) => [t.id, t.name])] as [ThemeId | "", string][]).map(([v, label]) => (
              <StyleTile key={v || "main"} label={label} tip={v ? label : `Same as main window (${themeById(p.theme).name})`} on={p.miniTheme === v} onPick={() => setLayout({ miniTheme: v })}>
                <StyleSample kind="miniKeys" attrs={sampleAttrs(p, { theme: v || p.theme }, true)} />
              </StyleTile>
            ))}
          </TileGroup>
        </div>
        <div className="setting-row mix-row">
          <span>Buttons</span>
          <TileGroup label="Mini player buttons">
            {([["", "Same as main"], ...BUTTON_STYLES.map(([v, l]) => [v, l])] as [ControlStyle | "", string][]).map(([v, label]) => (
              <StyleTile
                key={v || "main"}
                label={label}
                tip={v ? label : `Same as main window (${BUTTON_STYLES.find(([x]) => x === p.controlStyle)?.[1]})`}
                on={p.miniStyle === v}
                onPick={() => setLayout({ miniStyle: v })}
              >
                <StyleSample kind="miniKeys" attrs={sampleAttrs(p, { style: v || p.controlStyle }, true)} />
              </StyleTile>
            ))}
          </TileGroup>
        </div>
        {MINI_ASPECTS.map((k) => (
          <MiniAspectRow key={k} k={k} p={p} />
        ))}
        {["soft-inset", "indented", "recessed"].includes(p.miniLook.surface ?? p.look.surface) && (
          <div className="setting-row">
            <span>{(p.miniLook.surface as string) === "recessed" ? "Edge depth" : "Inset depth"}</span>
            <span className="depth-ctl">
              <input type="range" min={3} max={30} step={1} value={p.miniDepth} onChange={(e) => setLayout({ miniDepth: Number(e.target.value) })} />
              <small className="hint">{p.miniDepth} px</small>
            </span>
          </div>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={settings.mini_shadow}
            onChange={(e) => invoke<Settings>("set_window_shadow", { mini: true, on: e.target.checked }).then(onSettings).catch(() => {})}
          />
          Shadow around the mini player
        </label>
        <p className="hint">The mini's opacity slider (in its drawer) goes down to 0%. At 0% it still comes back fully when you hover over it.</p>
      </section>
    </>
  );
}

/** The lip choices only matter when something is Lipped. */
function usesLip(main: ControlStyle, advanced: Record<GroupKey, GroupStyle>): boolean {
  return main === "heavy" || Object.values(advanced).includes("heavy");
}

function AspectRow<K extends AspectKey>({ k, p, value, onChange }: { k: K; p: LayoutPrefs; value: Aspects[K]; onChange: (v: Aspects[K]) => void }) {
  const a = ASPECTS[k];
  return (
    <div className="setting-row mix-row">
      <span>{a.label}</span>
      <TileGroup label={a.label}>
        {a.options.map(([v, label]) => (
          <StyleTile key={v} label={label} on={value === v} onPick={() => onChange(v as Aspects[K])}>
            <Sample p={p} k={k} v={v} />
          </StyleTile>
        ))}
      </TileGroup>
    </div>
  );
}

/** A row of tiles, one Tab stop like a set of radio buttons: Tab lands on the
 *  picked tile (or the first), the arrow keys move along the row and pick. */
function TileGroup({ label, children }: { label: string; children: ReactNode }) {
  const tiles = Children.toArray(children).filter(isValidElement) as ReactElement<{ on: boolean; tabbable?: boolean }>[];
  const anyOn = tiles.some((t) => t.props.on);
  return (
    <div
      className="style-tiles"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>(":scope > .style-opt")];
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (at < 0) return;
        e.preventDefault();
        const next = all[(at + step + all.length) % all.length];
        next.focus();
        next.click();
      }}
    >
      {tiles.map((t, i) => cloneElement(t, { tabbable: t.props.on || (!anyOn && i === 0) }))}
    </div>
  );
}

/** One option as a fixed-size tile: a live sample on top, its name below.
 *  Every tile is the same size, so nothing moves when you pick one. */
function StyleTile({ label, tip, on, onPick, tabbable, children }: { label: string; tip?: string; on: boolean; onPick: () => void; tabbable?: boolean; children: ReactNode }) {
  return (
    <div
      className={"style-opt" + (on ? " on" : "")}
      role="radio"
      aria-checked={on}
      tabIndex={tabbable ? 0 : -1}
      title={tip ?? label}
      onClick={(e) => keepInPlace(e.currentTarget, onPick)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          keepInPlace(e.currentTarget, onPick);
        }
      }}
    >
      {children}
      <span className="style-opt-name">{label}</span>
    </div>
  );
}

/** Run a pick, then scroll so `el` stays where it was on screen. A new font or
 *  window style resizes everything above it, which would otherwise slide the
 *  row out from under the mouse. */
function keepInPlace(el: HTMLElement, pick: () => void) {
  const before = el.getBoundingClientRect().top;
  const settle = () => {
    if (!el.isConnected) return;
    const moved = el.getBoundingClientRect().top - before;
    if (Math.abs(moved) < 1) return;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) {
        p.scrollTop += moved;
        return;
      }
    }
    window.scrollBy(0, moved);
  };
  pick();
  // setLayout applies the look at once, so most of the shift can be undone
  // before anything is drawn; check again once React has re-rendered (a note
  // appearing or going away moves things too).
  settle();
  requestAnimationFrame(() => requestAnimationFrame(settle));
}

type Over = Record<string, string>;

/** The data attributes a sample wears: the current look (or the mini's), with
 *  "over" changed. A value of "theme" means no attribute, as on <html>. */
function sampleAttrs(p: LayoutPrefs, over: Over, mini = false): Record<string, string> {
  const theme = (over.theme || (mini && p.miniTheme) || p.theme) as ThemeId;
  const style = over.style || (mini && p.miniStyle) || p.controlStyle;
  const a: Record<string, string> = { theme, tone: themeById(theme).tone, style, shape: p.shape, rows: p.rows };
  for (const g of GROUPS) a["s-" + g.key] = p.advanced[g.key] === "follow" ? style : p.advanced[g.key];
  const look: Record<string, string> = { ...p.look, ...(mini ? (p.miniLook as Record<string, string>) : {}) };
  for (const [k, v] of Object.entries(look)) if (v !== "theme") a[k] = v;
  for (const [k, v] of Object.entries(over)) {
    if (k === "theme" || k === "style") continue;
    if (v === "theme") delete a[k];
    else a[k] = v;
  }
  if (mini) a.mini = "";
  return a;
}

/** Style rows, top to bottom. */
const STYLE_ORDER: (AspectKey | "style")[] = ["font", "surface", "style", "corners", "lip", "lipshadow", "inputs", "toggles"];

/** What each Style row's tiles show: the real part that setting changes. */
const MAIN_KIND: Record<AspectKey | "style", SampleKind> = {
  style: "keys",
  font: "song",
  corners: "art",
  surface: "card",
  lip: "keys",
  lipshadow: "keys",
  inputs: "search",
  toggles: "toggle",
};
const GROUP_KIND: Record<GroupKey, SampleKind> = { play: "play", skip: "skip", toggles: "toggles", status: "status", sliders: "slider", topbar: "topbar" };
const LIPPED_KEYS: Over = { "s-play": "heavy", "s-skip": "heavy" };

/** Player parts set apart in Advanced ignore the Buttons choice: say so, with a way out. */
function PinnedNote({ p, what }: { p: LayoutPrefs; what: string }) {
  const pinned = GROUPS.filter((g) => p.advanced[g.key] !== "follow");
  if (!pinned.length) return null;
  const them = pinned.length === 1 ? "it" : "them";
  return (
    <p className="hint mix-note">
      {pinned.length === 1 ? "One part of the player keeps" : `${pinned.length} parts of the player keep`} its own style from Advanced (
      {pinned.map((g) => g.label.toLowerCase()).join(", ")}), so {what} doesn't change {them}.{" "}
      <button className="link" onClick={() => setLayout({ advanced: Object.fromEntries(GROUPS.map((g) => [g.key, "follow"])) as Record<GroupKey, GroupStyle> })}>
        Let {what} style {them} too
      </button>
    </p>
  );
}

/** A Style-section option: the current look with only this one setting changed. */
function Sample({ p, k, v }: { p: LayoutPrefs; k: AspectKey | "style"; v: string }) {
  // Keys set apart in Advanced keep their own style here too, as in the
  // player; lip metal and rim shadow only show on lipped keys.
  const over: Over =
    k === "style" ? { style: v } : k === "lip" || k === "lipshadow" ? { style: "heavy", ...LIPPED_KEYS, [k]: v } : { [k]: v };
  return <StyleSample kind={MAIN_KIND[k]} attrs={sampleAttrs(p, over)} />;
}

/** Pairings that can look weak: say so, but never block (the library's rule). */
function mixNote(look: Aspects, buttons: ControlStyle): string {
  if (look.surface === "soft-inset" && look.corners === "sharp") return "soft inset windows read best with rounded corners.";
  if (look.font === "pixel" && look.inputs === "notebook") return "pixel letters and handwritten fields fight a little.";
  if (buttons === "cut-paper" && look.surface === "glass") return "cut paper buttons look stuck on over glass; Paper windows suit them better.";
  if (buttons === "neon" && look.surface === "paper") return "neon glow is hard to see on paper.";
  return "";
}

/** A small live preview drawn with the theme's own colours. */
function ThemeCard({ t, selected, sideDefault, heavy, onPick }: { t: ThemeInfo; selected: boolean; sideDefault?: "dark" | "light"; heavy: boolean; onPick: () => void }) {
  const s = t.swatch;
  return (
    <button className={`theme-card ${selected ? "on" : ""}`} onClick={onPick} title={`${t.name}: ${t.feel}`} data-preview-theme={t.id}>
      <span className="tc-preview" style={{ background: s.bg, color: s.fg }}>
        <span className="tc-side" style={{ background: s.panel }}>
          <i style={{ background: s.accent }} />
          <i />
          <i />
        </span>
        <span className="tc-main">
          <span className="tc-row" />
          <span className="tc-row cur" style={{ background: `color-mix(in srgb, ${s.accent} 18%, transparent)` }} />
          <span className="tc-row" />
        </span>
        <span className="tc-bar" style={{ background: s.panel }}>
          <span className={`tc-play ${heavy ? "heavy" : ""}`} style={heavy ? { background: s.accent } : { background: s.fg }} />
          <span className="tc-seek">
            <span style={{ background: s.accent }} />
          </span>
        </span>
      </span>
      <span className="tc-label">
        <b>{t.name}</b>
        <small>
          {t.feel}
          {t.id === "downtify" ? " · default" : ""}
        </small>
      </span>
      {selected && <span className="tc-check">✓</span>}
      {sideDefault && !selected && (
        <span className="tc-side-badge" title={`The sun and moon button brings you here (your ${sideDefault} side)`}>
          {sideDefault === "dark" ? "☾" : "☀"}
        </span>
      )}
    </button>
  );
}

/** One-click looks from the design library, plus mixes you saved yourself. */
function Presets({ p }: { p: LayoutPrefs }) {
  const [name, setName] = useState("");
  const now = currentMix(p);
  const pinned = GROUPS.filter((g) => p.advanced[g.key] !== "follow");

  function save() {
    const n = name.trim();
    if (!n) return;
    const others = p.mixes.filter((m) => m.name.toLowerCase() !== n.toLowerCase());
    setLayout({ mixes: [...others, { name: n, mix: now }] });
    setName("");
  }

  return (
    <section className="card">
      <h2>Presets</h2>
      <p className="hint">A preset sets the colours, buttons and every part of the style at once. Change anything afterwards to make it yours.</p>
      <div className="preset-grid">
        {PRESETS.filter((pr) => !p.hiddenPresets.includes(pr.name)).map((pr) => (
          <span key={pr.name} className="preset-wrap">
            <button className={`preset ${sameMix(now, pr.mix) ? "on" : ""}`} onClick={() => applyMix(pr.mix)} title={`${pr.name}: ${themeById(pr.mix.theme).name} colours, ${BUTTON_STYLES.find(([v]) => v === pr.mix.buttons)?.[1]} buttons`}>
              <span className="preset-swatch" style={{ background: themeById(pr.mix.theme).swatch.bg }}>
                <i style={{ background: themeById(pr.mix.theme).swatch.accent }} />
              </span>
              <b>{pr.name}</b>
              <small>{pr.feel}</small>
            </button>
            <button className="icon preset-x" title={`Remove "${pr.name}" from Presets`} onClick={() => setLayout({ hiddenPresets: [...p.hiddenPresets, pr.name] })}>
              ✕
            </button>
          </span>
        ))}
      </div>
      {p.hiddenPresets.length > 0 && (
        <div className="preset-restore">
          <span className="hint">
            {p.hiddenPresets.length} preset{p.hiddenPresets.length === 1 ? "" : "s"} removed.
          </span>
          <button className="small" onClick={() => setLayout({ hiddenPresets: [] })}>
            Restore default presets
          </button>
        </div>
      )}
      {pinned.length > 0 && (
        <p className="hint mix-note">
          {pinned.length === 1 ? "One part of the player keeps" : `${pinned.length} parts of the player keep`} its own style from Advanced ({pinned.map((g) => g.label.toLowerCase()).join(", ")}), so presets don't change {pinned.length === 1 ? "it" : "them"}.{" "}
          <button className="link" onClick={() => setLayout({ advanced: Object.fromEntries(GROUPS.map((g) => [g.key, "follow"])) as Record<GroupKey, GroupStyle> })}>
            Let presets style {pinned.length === 1 ? "it" : "them"} too
          </button>
        </p>
      )}

      <h3 className="adv-sub">My mixes</h3>
      {p.mixes.length > 0 ? (
        <div className="mix-list">
          {p.mixes.map((m) => (
            <span key={m.name} className={`mix-chip ${sameMix(now, m.mix) ? "on" : ""}`}>
              <button className="chip-btn" onClick={() => applyMix(m.mix)} title={`Use "${m.name}"`}>
                <span className="preset-dot" style={{ background: themeById(m.mix.theme).swatch.accent }} />
                {m.name}
              </button>
              <button className="icon" title={`Delete "${m.name}"`} onClick={() => setLayout({ mixes: p.mixes.filter((x) => x.name !== m.name) })}>
                ✕
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="hint">None yet. Make the look your own, then save it here by name.</p>
      )}
      <div className="mix-save">
        <input value={name} placeholder="Name this mix" maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        <button className="small" disabled={!name.trim()} onClick={save}>
          {p.mixes.some((m) => m.name.toLowerCase() === name.trim().toLowerCase()) ? "Update" : "Save this mix"}
        </button>
      </div>
    </section>
  );
}

/** One of the mini's own style choices, with "same as main window" first. */
function MiniAspectRow({ k, p }: { k: AspectKey; p: LayoutPrefs }) {
  const a = k === "surface" ? { ...ASPECTS.surface, label: "Window" } : ASPECTS[k];
  const mainLabel = a.options.find(([v]) => v === p.look[k])?.[1] ?? "";
  const opts: (readonly [string, string])[] = [
    ["", "Same as main"],
    ...a.options.filter(([v]) => k !== "surface" || MINI_SURFACES.includes(v)),
    ...(k === "surface" ? MINI_EXTRA_SURFACES : []),
  ];
  const kind: SampleKind = k === "font" ? "song" : k === "lip" || k === "lipshadow" ? "miniKeys" : "mini";
  const pick = (v: string) => {
    const next = { ...p.miniLook } as Record<string, string>;
    if (v === "") delete next[k];
    else next[k] = v;
    setLayout({ miniLook: next as Partial<Aspects> });
  };
  return (
    <div className="setting-row mix-row">
      <span>{a.label}</span>
      <TileGroup label={"Mini player " + a.label}>
        {opts.map(([v, label]) => (
          <StyleTile key={v || "main"} label={label} tip={v ? label : `Same as main window (${mainLabel})`} on={(p.miniLook[k] ?? "") === v} onPick={() => pick(v)}>
            <StyleSample kind={kind} attrs={sampleAttrs(p, { [k]: v || p.look[k], ...(kind === "miniKeys" ? LIPPED_KEYS : {}) }, true)} />
          </StyleTile>
        ))}
      </TileGroup>
    </div>
  );
}

/** "Machined, Raised buttons" for the sun/moon line. */
function lookSummary(theme: ThemeId, t?: { buttons: ControlStyle }): string {
  const name = themeById(theme).name;
  return t ? `${name}, ${BUTTON_STYLES.find(([v]) => v === t.buttons)?.[1]} buttons` : name;
}
