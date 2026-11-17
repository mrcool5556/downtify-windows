import { useState, type ReactNode } from "react";
import { ButtonShape, GROUPS, GroupKey, GroupStyle, LayoutPrefs, RowStyle, ShowKey, applyMix, applyMixToMini, currentMix, setLayout, useLayout } from "../layout";
import { ASPECTS, AspectKey, Aspects, BUTTON_STYLES, ControlStyle, MINI_ASPECTS, MINI_EXTRA_SURFACES, MINI_SURFACES, PRESETS, THEMES, ThemeId, ThemeInfo, sameMix, themeById } from "../themes";
import { invoke } from "@tauri-apps/api/core";
import { Settings } from "../api";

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
        <div className="setting-row mix-row">
          <span>Buttons</span>
          <div className="style-tiles" role="radiogroup" aria-label="Buttons">
            {BUTTON_STYLES.map(([v, label, tip]) => (
              <StyleTile key={v} label={label} tip={tip} on={p.controlStyle === v} onPick={() => setLayout({ controlStyle: v })}>
                <Sample p={p} k="style" v={v} />
              </StyleTile>
            ))}
          </div>
        </div>
        {(Object.keys(ASPECTS) as AspectKey[])
          .filter((k) => (k === "lip" || k === "lipshadow" ? usesLip(p.controlStyle, p.advanced) : true))
          .map((k) => (
            <AspectRow key={k} k={k} p={p} value={p.look[k]} onChange={(v) => setLayout({ look: { ...p.look, [k]: v } as Aspects })} />
          ))}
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
            <div className="seg seg-text seg-wrap" role="radiogroup" aria-label={g.label}>
              {(
                [
                  ["follow", "Follow", "Same as the Buttons choice in Style"],
                  // Sliders only come flat or lipped; the other styles are for keys.
                  ...BUTTON_STYLES.filter(([v]) => g.key !== "sliders" || v === "modern" || v === "heavy"),
                ] as [GroupStyle, string, string][]
              ).map(([v, label, tip]) => (
                <button key={v} className={p.advanced[g.key] === v ? "on" : ""} title={tip} onClick={() => setLayout({ advanced: { ...p.advanced, [g.key as GroupKey]: v } })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <h3 className="adv-sub">Shape and selection</h3>
        <div className="setting-row">
          <span>Player key shape</span>
          <div className="seg seg-text" role="radiogroup" aria-label="Player key shape">
            {(
              [
                ["default", "Default"],
                ["round", "Round"],
                ["square", "Square"],
              ] as [ButtonShape, string][]
            ).map(([v, label]) => (
              <button key={v} className={p.shape === v ? "on" : ""} onClick={() => setLayout({ shape: v })}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row">
          <span>Selected songs and playlists</span>
          <div className="seg seg-text" role="radiogroup" aria-label="Selected rows">
            {(
              [
                ["simple", "Simple"],
                ["highlight", "Highlighted"],
              ] as [RowStyle, string][]
            ).map(([v, label]) => (
              <button key={v} className={p.rows === v ? "on" : ""} onClick={() => setLayout({ rows: v })}>
                {label}
              </button>
            ))}
          </div>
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
        <div className="setting-row">
          <span>Theme</span>
          <select value={p.miniTheme} onChange={(e) => setLayout({ miniTheme: e.target.value as ThemeId | "" })}>
            <option value="">Same as main window ({themeById(p.theme).name})</option>
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="setting-row">
          <span>Buttons</span>
          <select value={p.miniStyle} onChange={(e) => setLayout({ miniStyle: e.target.value as ControlStyle | "" })}>
            <option value="">Same as main window ({BUTTON_STYLES.find(([v]) => v === p.controlStyle)?.[1]})</option>
            {BUTTON_STYLES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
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
      <div className="style-tiles" role="radiogroup" aria-label={a.label}>
        {a.options.map(([v, label]) => (
          <StyleTile key={v} label={label} on={value === v} onPick={() => onChange(v as Aspects[K])}>
            <Sample p={p} k={k} v={v} />
          </StyleTile>
        ))}
      </div>
    </div>
  );
}

/** One option as a fixed-size tile: a live sample on top, its name below.
 *  Every tile is the same size, so nothing moves when you pick one. */
function StyleTile({ label, tip, on, onPick, children }: { label: string; tip?: string; on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <div
      className={"style-opt" + (on ? " on" : "")}
      role="radio"
      aria-checked={on}
      tabIndex={0}
      title={tip ?? label}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
    >
      {children}
      <span className="style-opt-name">{label}</span>
    </div>
  );
}

/** A small sample of one option, drawn by the real style rules (mix.css's
 *  .pv copies): the current look with only this one setting changed. */
function Sample({ p, k, v }: { p: LayoutPrefs; k: AspectKey | "style"; v: string }) {
  const look: Record<string, string> = { ...p.look, style: p.controlStyle, [k]: v };
  // Lip metal and rim shadow only show on lipped buttons.
  if (k === "lip" || k === "lipshadow") look.style = "heavy";
  const attrs: Record<string, string> = { "data-pv-theme": p.theme, "data-tone": themeById(p.theme)?.tone ?? "dark" };
  for (const [a, val] of Object.entries(look)) if (val !== "theme") attrs["data-" + a] = val;
  let body: ReactNode;
  switch (k) {
    case "font":
      body = <span className="pv-font">Aa</span>;
      break;
    case "surface":
      body = <span className="card pv-card" />;
      break;
    case "inputs":
      body = <input className="pv-input" value="Aa" readOnly tabIndex={-1} />;
      break;
    case "toggles":
      body = (
        <span className="pill-toggle on">
          <span className="pill-knob" />
        </span>
      );
      break;
    case "corners":
      body = (
        <button className="small" tabIndex={-1}>
          Aa
        </button>
      );
      break;
    default:
      body = (
        <button className="primary" tabIndex={-1}>
          Aa
        </button>
      );
  }
  return (
    <span className="pv" aria-hidden="true" {...attrs}>
      {body}
    </span>
  );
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
  return (
    <div className="setting-row">
      <span>{a.label}</span>
      <select
        value={p.miniLook[k] ?? ""}
        onChange={(e) => {
          const next = { ...p.miniLook } as Record<string, string>;
          if (e.target.value === "") delete next[k];
          else next[k] = e.target.value;
          setLayout({ miniLook: next as Partial<Aspects> });
        }}
      >
        <option value="">Same as main window ({mainLabel})</option>
        {[...a.options.filter(([v]) => k !== "surface" || MINI_SURFACES.includes(v)), ...(k === "surface" ? MINI_EXTRA_SURFACES : [])].map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** "Machined, Raised buttons" for the sun/moon line. */
function lookSummary(theme: ThemeId, t?: { buttons: ControlStyle }): string {
  const name = themeById(theme).name;
  return t ? `${name}, ${BUTTON_STYLES.find(([v]) => v === t.buttons)?.[1]} buttons` : name;
}
