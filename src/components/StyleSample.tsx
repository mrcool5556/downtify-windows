import { useLayoutEffect, useRef } from "react";
import stylesCss from "../styles.css?inline";
import themesCss from "../themes.css?inline";
import mixCss from "../mix.css?inline";
import miniCss from "../mini-readable.css?inline";

/**
 * A tiny live sample of one style option, for the Theme page's tiles.
 *
 * The app's look is written against <html>'s data attributes (data-theme,
 * data-style, data-font…), so it always styles the whole window. A sample has
 * to show a *different* setting, so each one is a shadow root: the window's
 * rules can't reach inside it, and it gets its own copy of the app's
 * stylesheets with ":root" / "html[…]" turned into ":host(…)". The sample's
 * host element then carries the attributes, and the real rules draw it
 * exactly as the window would look with that setting.
 */

let sheet: CSSStyleSheet | null = null;

/** ":root[data-a][data-b]:not([x])" → ":host([data-a][data-b]:not([x]))". */
function hostify(css: string): string {
  return (
    css
      // @font-face can't live in a shadow root; the document already has them.
      .replace(/@font-face\s*\{[^}]*\}/g, "")
      .replace(/(?::root|html(?=\[))((?:\[[^\]]*\]|:not\([^()]*(?:\([^()]*\)[^()]*)*\))*)/g, (_m, rest: string) => (rest ? `:host(${rest})` : ":host"))
  );
}

function sharedSheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(
      [stylesCss, themesCss, mixCss, miniCss].map(hostify).join("\n") +
        `
:host {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
  font-family: var(--app-font, "Segoe UI", system-ui, sans-serif);
  color: var(--fg);
  --mini-alpha: 1;
}
.sm-btn, .sm-input { min-width: 0; min-height: 24px; height: 24px; padding: 0 8px; font-size: 11px; line-height: 1; font-family: inherit; box-sizing: border-box; }
.sm-input { width: 50px; }
.sm-font { font: 700 18px/1 var(--app-font-display); }
.sm-card { display: block; width: 56px; height: 30px; padding: 0; margin: 0; }
.sm-keys { display: flex; align-items: center; gap: 4px; zoom: 0.8; }
.sm-range { width: 52px; margin: 0; }
.sm-mini { width: 60px; height: 30px; border-width: 1px; border-style: solid; box-sizing: border-box; }
.sm-song { width: 64px; text-align: left; line-height: 1.15; }
.sm-song-t { font: 700 11px/1.15 var(--app-font-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sm-song-a { font-size: 9.5px; color: var(--fg-2); white-space: nowrap; }
.sm-art { width: 30px; height: 30px; min-width: 0; margin: 0; background: linear-gradient(135deg, #d9534f, #6b4fd9 60%, #2f7fd1); }
.sm-search { width: 62px; height: 22px; min-width: 0; padding: 0 5px; gap: 3px; font-size: 10px; box-sizing: border-box; }
.sm-search input { width: 100%; min-width: 0; padding: 0; font-size: 10px; border: 0; background: transparent; box-shadow: none; }
.sm-search .searchbox-icon { font-size: 10px; }
.sm-minikeys { width: 64px; height: 36px; display: grid; place-items: center; }
.sm-minikeys .sm-keys { zoom: 0.62; }
.pill-toggle { transform: scale(0.85); }
:host([data-surface="glass"]) {
  background:
    radial-gradient(circle at 20% 15%, color-mix(in srgb, var(--accent) 45%, transparent), transparent 60%),
    radial-gradient(circle at 85% 90%, color-mix(in srgb, var(--fg) 18%, transparent), transparent 55%);
}
`,
    );
  }
  return sheet;
}

/** Sample markup, all drawn by the app's own classes. */
const PLAY = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M5 3l8 5-8 5z"/></svg>`;
const NEXT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M10 3h2v10h-2zM3 3l6 5-6 5z"/></svg>`;
const SHUF = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 4h3l6 8h3M2 12h3l6-8h3"/></svg>`;
const BACK = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3 5 8l5 5"/></svg>`;

const SAMPLES = {
  button: `<button class="primary sm-btn">Aa</button>`,
  small: `<button class="small sm-btn">Aa</button>`,
  font: `<span class="sm-font">Aa</span>`,
  card: `<span class="card sm-card"></span>`,
  input: `<input class="sm-input" value="Aa" readonly tabindex="-1">`,
  toggle: `<span class="pill-toggle on"><span class="pill-knob"></span></span>`,
  play: `<div class="sm-keys"><button class="icon big k-play">${PLAY}</button></div>`,
  skip: `<div class="sm-keys"><button class="icon k-skip">${NEXT}</button></div>`,
  toggles: `<div class="sm-keys"><button class="icon k-toggle on">${SHUF}</button></div>`,
  status: `<div class="sm-keys"><span class="k-status"><button class="icon heart k-status k-heart">♡</button></span></div>`,
  slider: `<div class="pb-seek"><input class="sm-range" type="range" min="0" max="100" value="45" style="background-size:45% 100%" tabindex="-1"></div>`,
  topbar: `<header class="topbar"><div class="histnav sm-keys"><button class="icon">${BACK}</button></div></header>`,
  keys: `<div class="sm-keys"><button class="icon k-skip">${NEXT}</button><button class="icon big k-play">${PLAY}</button></div>`,
  rows: `<table class="tracks" style="width:58px;border-collapse:collapse;font-size:9px"><tbody><tr><td class="c-title">&nbsp;</td></tr><tr class="selected"><td class="c-title">Aa</td></tr></tbody></table>`,
  mini: `<div class="mini sm-mini"></div>`,
  /** A song's title and artist: title in the display font, artist in the body font. */
  song: `<div class="sm-song"><div class="sm-song-t">Song title</div><div class="sm-song-a">Artist</div></div>`,
  /** An album cover, rounded by Corners. */
  art: `<div class="pb-art sm-art"></div>`,
  /** The top bar's search box, drawn by Text fields. */
  search: `<div class="searchbox sm-search"><span class="searchbox-icon">⌕</span><input placeholder="Search" tabindex="-1" readonly></div>`,
  /** The mini's keys inside a small mini window, so the theme's own background shows. */
  miniKeys: `<div class="mini sm-mini sm-minikeys"><div class="sm-keys"><button class="icon k-skip">${NEXT}</button><button class="icon big k-play">${PLAY}</button></div></div>`,
};
export type SampleKind = keyof typeof SAMPLES;

/** attrs: data-* attributes for the sample (theme, tone, style, s-*, font…), without the "data-" prefix. */
export function StyleSample({ kind, attrs }: { kind: SampleKind; attrs: Record<string, string> }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const host = ref.current!;
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [sharedSheet()];
    if (root.innerHTML !== SAMPLES[kind]) root.innerHTML = SAMPLES[kind];
  }, [kind]);
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) data["data-" + k] = v;
  return <span ref={ref} className="pv" aria-hidden="true" {...data} />;
}
