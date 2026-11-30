/**
 * Lancer Stelar Map: constants and small helpers. Labels are Portuguese (no lang files).
 */
export const MODULE_ID = "lancer-stelar-map";
export const MODULE_TITLE = "Mapa Estelar";
export const SOCKET = `module.${MODULE_ID}`;
export const PATH = `modules/${MODULE_ID}`;

export const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
));

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const num = (value, fallback, min = -Infinity, max = Infinity) => {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
};

export const str = (value, fallback = "", max = 4000) => (typeof value === "string" ? value.slice(0, max) : fallback);

export const bool = (value, fallback = false) => (typeof value === "boolean" ? value : fallback);

const HEX = /^#[0-9a-f]{6}$/i;
export const color = (value, fallback = null) => {
  if ( typeof value !== "string" ) return fallback;
  const v = value.trim();
  if ( HEX.test(v) ) return v.toLowerCase();
  if ( /^#[0-9a-f]{3}$/i.test(v) ) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toLowerCase();
  const rgb = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if ( rgb ) return rgbToHex(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]));
  return fallback;
};

export const isId = value => typeof value === "string" && /^[\w-]{1,40}$/.test(value);

/** Random id that is safe as a key and a DOM attribute. */
export function uid(prefix = "o") {
  const r = globalThis.foundry?.utils?.randomID?.(10) ?? Math.random().toString(36).slice(2, 12);
  return `${prefix}${r}`;
}

export function hexToRgb(hex) {
  const n = parseInt(color(hex, "#888888").slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  const c = v => clamp(Math.round(v), 0, 255);
  return `#${((1 << 24) | (c(r) << 16) | (c(g) << 8) | c(b)).toString(16).slice(1)}`;
}

/** WebGL wants colours as 0..1 floats. */
export const glColor = hex => hexToRgb(hex).map(v => v / 255);

export function hexToRgba(hex, alpha = 1) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Mix a hex colour with black (t < 0) or white (t > 0). */
export function shade(hex, t) {
  const [r, g, b] = hexToRgb(hex);
  const target = t < 0 ? 0 : 255;
  const k = Math.abs(t);
  return rgbToHex(r + (target - r) * k, g + (target - g) * k, b + (target - b) * k);
}

export function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
}

/** Seeded PRNG (mulberry32). */
export function rng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return function() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a string into a 32-bit seed. */
export function hashSeed(text) {
  let h = 2166136261;
  for ( const ch of String(text ?? "") ) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const randomSeed = () => Math.floor(Math.random() * 2 ** 31) + 1;

const DIACRITICS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, "g");
export const fold = s => String(s ?? "").normalize("NFD").replace(DIACRITICS, "").toLowerCase();

/** Format a number the Brazilian way. */
export function fmt(value, digits = 1) {
  if ( !Number.isFinite(value) ) return "—";
  return value.toLocaleString("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** Server-synchronised clock (ms), so every screen sees the orbits in the same place. */
export function now() {
  try {
    const t = game?.time?.serverTime;
    if ( Number.isFinite(t) && t > 0 ) return t;
  } catch ( err ) { /* fall back */ }
  return Date.now();
}

export function userColor(user) {
  const c = user?.color;
  if ( !c ) return "#4fd1ff";
  return typeof c === "string" ? c : (c.css ?? String(c));
}
