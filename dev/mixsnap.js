// Dev check: snapshot the computed look of dev/mixframe.html over many mixes,
// so a change to the style generator can be proved to leave the window alone.
// In a browser on the Vite dev server:  const s = await import("/dev/mixsnap.js"); await s.snap()
// returns a { combo: { element: styles } } object; diff two with s.diff(a, b).
const PROPS = [
  "font-family", "font-weight", "color", "background-color", "background-image", "background-size",
  "border-top-width", "border-top-color", "border-bottom-width", "border-bottom-color", "border-left-width",
  "border-top-left-radius", "box-shadow", "transform", "width", "height", "padding-top", "padding-left",
  "min-width", "min-height", "text-shadow", "backdrop-filter", "opacity", "content", "inset",
];
const THEMES = ["downtify", "studio-light", "night-glass", "machined", "cozy", "retro-console"];
const STYLES = ["modern", "heavy", "raised", "inset", "neon", "cut-paper", "bevel95"];
const ASPECTS = {
  font: ["studio", "machined", "paper", "pixel", "neon"],
  corners: ["sharp", "rounded", "pill"],
  surface: ["flat", "soft-inset", "indented", "glass", "paper", "bevel"],
  lip: ["gold", "silver", "bronze", "ink", "accent"],
  lipshadow: ["none", "drop"],
  inputs: ["boxed", "sunk", "underline", "notebook"],
  toggles: ["pill", "flap", "retro"],
};

export function combos() {
  const out = [];
  for (const theme of THEMES) for (const style of STYLES) out.push({ theme, style });
  for (const theme of ["downtify", "studio-light", "machined"])
    for (const [k, vs] of Object.entries(ASPECTS)) for (const v of vs) out.push({ theme, style: "heavy", [k]: v });
  out.push({ theme: "machined", style: "heavy", font: "machined", corners: "pill", surface: "soft-inset", lip: "gold", inputs: "sunk", toggles: "pill" });
  out.push({ theme: "cozy", style: "cut-paper", font: "paper", corners: "sharp", surface: "paper", inputs: "notebook", toggles: "flap" });
  out.push({ theme: "retro-console", style: "bevel95", font: "pixel", corners: "sharp", surface: "bevel", inputs: "sunk", toggles: "retro" });
  out.push({ theme: "night-glass", style: "neon", font: "neon", corners: "rounded", surface: "glass", lip: "accent", inputs: "underline", toggles: "pill" });
  return out;
}

function grab(doc) {
  const res = {};
  const win = doc.defaultView;
  [...doc.querySelectorAll("body *")].forEach((el, i) => {
    const key = i + ":" + el.tagName + "." + [...el.classList].join(".");
    for (const pseudo of [null, "::after", "::before"]) {
      const cs = win.getComputedStyle(el, pseudo);
      res[key + (pseudo || "")] = PROPS.map((p) => cs.getPropertyValue(p)).join("|");
    }
  });
  return res;
}

function load(q) {
  return new Promise((resolve) => {
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;left:-2000px;top:0;width:900px;height:500px";
    f.src = "/dev/mixframe.html?" + new URLSearchParams(q);
    f.onload = () => setTimeout(async () => {
      await f.contentDocument.fonts.ready;
      const r = grab(f.contentDocument);
      f.remove();
      resolve(r);
    }, 150);
    document.body.appendChild(f);
  });
}

export async function snap() {
  const out = {};
  for (const q of combos()) out[JSON.stringify(q)] = await load(q);
  return out;
}

export function diff(a, b) {
  const lines = [];
  for (const c of Object.keys(a)) {
    if (!b[c]) { lines.push("missing combo " + c); continue; }
    for (const el of Object.keys(a[c])) {
      if (a[c][el] !== b[c][el]) {
        const x = a[c][el].split("|"), y = (b[c][el] || "").split("|");
        const props = PROPS.filter((_, i) => x[i] !== y[i]).map((p, _) => `${p}: ${x[PROPS.indexOf(p)]} -> ${y[PROPS.indexOf(p)]}`);
        lines.push(`${c} ${el}: ${props.join("; ")}`);
      }
    }
  }
  return lines;
}
