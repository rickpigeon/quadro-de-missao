/**
 * Lancer Stelar Map: storage. Everything lives in one world setting (`atlas`) that every player can read
 * and only the GM can write (Foundry's SETTINGS_MODIFY permission), so the map is "view for all, edit for the GM".
 *
 * atlas = { v, rev, shown, order: [mapId], maps: { [mapId]: StarMap } }
 * StarMap = { id, name, kind, players, parent, view, style, scale, time, factions, objects }
 */
import { MODULE_ID, bool, clamp, color, isId, num, randomSeed, str, uid } from "./constants.mjs";
import {
  COMMON_FIELDS, DEFAULT_FACTIONS, GRIDS, POINT_TYPES, ROUTE_STYLES, THEMES, TYPES, UNITS
} from "./catalog.mjs";

export function setting(key, fallback = null) {
  try {
    return game.settings.get(MODULE_ID, key);
  } catch ( err ) {
    return fallback;
  }
}

const clone = value => (globalThis.foundry?.utils?.deepClone ? foundry.utils.deepClone(value) : structuredClone(value));
const has = (table, key) => typeof key === "string" && Object.prototype.hasOwnProperty.call(table, key);
const coord = v => Math.round(num(v, 0, -1e7, 1e7) * 100) / 100;

/* ---------------------------------------------------------------------------------------------- */
/* Objects                                                                                          */
/* ---------------------------------------------------------------------------------------------- */

export function normalizeOrbit(raw) {
  if ( !raw || typeof raw !== "object" || !isId(raw.p) ) return null;
  let a = num(raw.a, 0, -1e6, 1e6) % 360;
  if ( a < 0 ) a += 360;
  return {
    p: raw.p,
    r: Math.round(num(raw.r, 60, 0, 1e7) * 100) / 100,
    a: Math.round(a * 100) / 100,
    s: num(raw.s, 1, -720, 720)
  };
}

export function normalizeField(f, raw) {
  switch ( f.kind ) {
    case "str": return str(raw, f.def ?? "", f.max ?? 200);
    case "text": return str(raw, f.def ?? "", f.max ?? 8000);
    case "num":
      if ( raw === null || raw === undefined || raw === "" ) return f.def ?? null;
      return num(raw, f.def ?? null, f.min ?? -Infinity, f.max ?? Infinity);
    case "bool": return bool(raw, f.def ?? false);
    case "color": return color(raw, f.def ?? null);
    case "pick": return has(f.table, raw) ? raw : f.def;
    case "faction":
    case "ref":
    case "map": return isId(raw) ? raw : "";
    case "journal": return typeof raw === "string" && raw.length <= 300 && /^[\w.-]+$/.test(raw) ? raw : "";
    case "seed": return Math.floor(num(raw, randomSeed(), 1, 2 ** 31));
    case "orbit": return normalizeOrbit(raw);
    default: return null;
  }
}

function numbers(value, max) {
  const flat = Array.isArray(value) ? value.map(Number).filter(Number.isFinite) : [];
  return flat.slice(0, max - (max % 2)).map(coord);
}

export function normalizeObject(o) {
  if ( !o || typeof o !== "object" || !has(TYPES, o.type) ) return null;
  const def = TYPES[o.type];
  const out = { id: isId(o.id) ? o.id : uid(), type: o.type };
  for ( const f of COMMON_FIELDS ) out[f.key] = normalizeField(f, o[f.key]);
  for ( const f of def.fields ) out[f.key] = normalizeField(f, o[f.key]);
  if ( POINT_TYPES.has(o.type) || o.type === "label" ) {
    out.x = coord(o.x);
    out.y = coord(o.y);
  }
  if ( o.type === "ship" || o.type === "fleet" ) {
    const path = numbers(o.path, 400);
    out.path = path.length >= 4 ? path : [];
    out.travel = normalizeTravel(o.travel);
  }
  if ( o.type === "region" ) {
    const pts = numbers(o.pts, 4000);
    if ( pts.length < 6 ) return null;
    out.pts = pts;
  }
  if ( o.type === "route" ) {
    const pts = numbers(o.pts, 4);
    out.pts = pts.length === 4 ? pts : [0, 0, 100, 0];
    out.mid = numbers(o.mid, 800);
    if ( !has(ROUTE_STYLES, out.style) ) out.style = "blink";
  }
  if ( o.type === "label" && !out.name ) out.name = "Texto";
  return out;
}

function normalizeTravel(t) {
  if ( !t || typeof t !== "object" ) return null;
  const start = num(t.start, 0, 0);
  const dur = num(t.dur, 0, 0, 600);
  if ( !start || !dur ) return null;
  return {
    x0: coord(t.x0), y0: coord(t.y0), x1: coord(t.x1), y1: coord(t.y1),
    start, dur,
    to: isId(t.to) ? t.to : "",
    orbit: normalizeOrbit(t.orbit)
  };
}

/* ---------------------------------------------------------------------------------------------- */
/* Maps                                                                                             */
/* ---------------------------------------------------------------------------------------------- */

export const MAP_KINDS = { setor: "Setor / galáxia", sistema: "Sistema estelar", livre: "Livre" };

export const STYLE_DEFAULTS = {
  theme: "abismo", nebula: 0.7, stars: 1, grid: "nenhuma", gridSize: 100, orbits: true, labels: 1,
  bodyScale: 1, minPx: true, hud: true, scan: true, seed: 1,
  image: "", imageW: 2000, imageX: 0, imageY: 0, imageOpacity: 0.8
};

export function normalizeFactions(list) {
  const src = Array.isArray(list) ? list : DEFAULT_FACTIONS;
  const seen = new Set();
  const out = [];
  for ( const f of src.slice(0, 60) ) {
    if ( !f || typeof f !== "object" ) continue;
    const id = isId(f.id) ? f.id : uid("f");
    if ( seen.has(id) ) continue;
    seen.add(id);
    out.push({ id, name: str(f.name, "Facção", 80) || "Facção", color: color(f.color, "#9aa6b2") });
  }
  return out;
}

export function normalizeMap(value, idHint = null) {
  const v = value && typeof value === "object" ? value : {};
  const s = v.style && typeof v.style === "object" ? v.style : {};
  const sc = v.scale && typeof v.scale === "object" ? v.scale : {};
  const tm = v.time && typeof v.time === "object" ? v.time : {};
  const view = v.view && typeof v.view === "object" && Number.isFinite(Number(v.view.zoom))
    ? { x: coord(v.view.x), y: coord(v.view.y), zoom: num(v.view.zoom, 1, 1e-5, 1e3) } : null;
  const objects = (Array.isArray(v.objects) ? v.objects : []).slice(0, 5000).map(normalizeObject).filter(Boolean);
  const seen = new Set();
  for ( const o of objects ) {
    if ( seen.has(o.id) ) o.id = uid();
    seen.add(o.id);
  }
  // Orbits and references must point at objects that exist (and never at themselves).
  for ( const o of objects ) {
    if ( o.orbit && (!seen.has(o.orbit.p) || o.orbit.p === o.id) ) o.orbit = null;
    if ( o.type === "belt" && o.p && (!seen.has(o.p) || o.p === o.id) ) o.p = "";
    if ( o.type === "route" ) {
      if ( o.a && !seen.has(o.a) ) o.a = "";
      if ( o.b && !seen.has(o.b) ) o.b = "";
    }
  }
  return {
    id: isId(v.id) ? v.id : (idHint ?? uid("m")),
    name: str(v.name, "Mapa sem nome", 120) || "Mapa sem nome",
    kind: has(MAP_KINDS, v.kind) ? v.kind : "livre",
    players: bool(v.players, false),
    parent: isId(v.parent) ? v.parent : "",
    created: num(v.created, Date.now(), 0),
    view,
    style: {
      theme: has(THEMES, s.theme) ? s.theme : STYLE_DEFAULTS.theme,
      nebula: num(s.nebula, STYLE_DEFAULTS.nebula, 0, 1.5),
      stars: num(s.stars, STYLE_DEFAULTS.stars, 0, 2.5),
      grid: has(GRIDS, s.grid) ? s.grid : STYLE_DEFAULTS.grid,
      gridSize: num(s.gridSize, STYLE_DEFAULTS.gridSize, 1, 1e6),
      orbits: bool(s.orbits, STYLE_DEFAULTS.orbits),
      labels: num(s.labels, STYLE_DEFAULTS.labels, 0.4, 3),
      bodyScale: num(s.bodyScale, STYLE_DEFAULTS.bodyScale, 0.05, 20),
      minPx: bool(s.minPx, STYLE_DEFAULTS.minPx),
      hud: bool(s.hud, STYLE_DEFAULTS.hud),
      scan: bool(s.scan, STYLE_DEFAULTS.scan),
      seed: Math.floor(num(s.seed, randomSeed(), 1, 2 ** 31)),
      image: str(s.image, "", 500),
      imageW: num(s.imageW, STYLE_DEFAULTS.imageW, 1, 1e7),
      imageX: coord(s.imageX),
      imageY: coord(s.imageY),
      imageOpacity: num(s.imageOpacity, STYLE_DEFAULTS.imageOpacity, 0, 1)
    },
    scale: {
      unit: has(UNITS, sc.unit) ? sc.unit : "al",
      per: num(sc.per, 100, 1e-6, 1e9),
      speed: num(sc.speed, 0.995, 0.0001, 0.999999),
      blink: bool(sc.blink, true)
    },
    time: {
      rate: num(tm.rate, 1, 0, 50),
      paused: bool(tm.paused, false),
      t0: num(tm.t0, 0, -1e12, 1e12),
      anchor: num(tm.anchor, 0, 0)
    },
    factions: normalizeFactions(v.factions),
    objects
  };
}

export function normalizeAtlas(value) {
  const v = value && typeof value === "object" ? value : {};
  const maps = {};
  const src = v.maps && typeof v.maps === "object" ? v.maps : {};
  for ( const [id, m] of Object.entries(src).slice(0, 200) ) {
    if ( !isId(id) ) continue;
    const map = normalizeMap({ ...m, id }, id);
    maps[map.id] = map;
  }
  const order = (Array.isArray(v.order) ? v.order : []).filter(id => maps[id]);
  for ( const id of Object.keys(maps) ) if ( !order.includes(id) ) order.push(id);
  for ( const m of Object.values(maps) ) if ( m.parent && !maps[m.parent] ) m.parent = "";
  return {
    v: 1,
    rev: num(v.rev, 0, 0),
    shown: isId(v.shown) && maps[v.shown] ? v.shown : "",
    order,
    maps
  };
}

/* ---------------------------------------------------------------------------------------------- */
/* Compact form (what is written to the world)                                                      */
/* ---------------------------------------------------------------------------------------------- */

const same = (a, b) => a === b || (a == null && b == null) || (typeof a === "object" && a && b && JSON.stringify(a) === JSON.stringify(b));

/** Drop every field that equals its default; normalizeObject puts them back. */
export function compactObject(o) {
  const def = TYPES[o.type];
  if ( !def ) return o;
  const out = { id: o.id, type: o.type };
  for ( const f of [...COMMON_FIELDS, ...def.fields] ) {
    const v = o[f.key];
    if ( f.kind === "seed" ) {
      out[f.key] = v;
      continue;
    }
    if ( v === undefined || same(v, f.def ?? null) ) continue;
    out[f.key] = v;
  }
  for ( const k of ["x", "y"] ) if ( o[k] ) out[k] = o[k];
  if ( o.pts ) out.pts = o.pts;
  if ( o.mid?.length ) out.mid = o.mid;
  if ( o.path?.length ) out.path = o.path;
  if ( o.travel ) out.travel = o.travel;
  return out;
}

export function compactAtlas(atlas) {
  const maps = {};
  for ( const [id, m] of Object.entries(atlas.maps) ) maps[id] = { ...m, objects: m.objects.map(compactObject) };
  return { ...atlas, maps };
}

/* ---------------------------------------------------------------------------------------------- */
/* Time                                                                                             */
/* ---------------------------------------------------------------------------------------------- */

/** Animation time of a map in seconds (the same on every screen). */
export function mapTime(map, nowMs) {
  const tm = map?.time;
  if ( !tm ) return nowMs / 1000;
  if ( tm.paused ) return tm.t0;
  if ( !tm.anchor ) return tm.t0 + (nowMs / 1000) * tm.rate;
  return tm.t0 + ((nowMs - tm.anchor) / 1000) * tm.rate;
}

/** Change speed or pause without making the orbits jump. */
export function retime(map, nowMs, { rate = map.time.rate, paused = map.time.paused } = {}) {
  const t = mapTime(map, nowMs);
  map.time = { rate: clamp(rate, 0, 50), paused: !!paused, t0: t, anchor: nowMs };
}

/* ---------------------------------------------------------------------------------------------- */
/* Settings                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

export function registerSettings() {
  game.settings.register(MODULE_ID, "atlas", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, "pingJogadores", {
    name: "Jogadores podem fazer sinais no mapa",
    hint: "Com duplo clique (ou a ferramenta de sinal), o jogador marca um ponto que aparece para todos. Não altera o mapa.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "abrirJogadores", {
    name: "Abrir o mapa nos jogadores ao mostrar",
    hint: "Quando o mestre clica em \"Mostrar aos jogadores\", a janela abre sozinha na tela de cada jogador.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "animacoes", {
    name: "Animações do Mapa Estelar",
    hint: "Só neste computador. Reduzidas: menos quadros por segundo e sem partículas extras. Desligadas: o mapa fica parado (as órbitas só andam quando algo muda).",
    scope: "client", config: true, type: String, default: "full",
    choices: { full: "Completas", reduced: "Reduzidas", off: "Desligadas" },
    onChange: () => Hooks.callAll(`${MODULE_ID}.prefs`)
  });
  game.settings.register(MODULE_ID, "qualidade", {
    name: "Resolução do Mapa Estelar",
    hint: "Só neste computador. Mais baixa alivia placas de vídeo fracas.",
    scope: "client", config: true, type: String, default: "1",
    choices: { 1: "Nativa", 0.75: "Média", 0.5: "Baixa" },
    onChange: () => Hooks.callAll(`${MODULE_ID}.prefs`)
  });
  game.settings.register(MODULE_ID, "tela", {
    name: "Efeito de tela holográfica",
    hint: "Só neste computador. Linhas de varredura e moldura de console por cima do mapa (quando o mapa usa a moldura).",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => Hooks.callAll(`${MODULE_ID}.prefs`)
  });
}

export const getAtlas = () => normalizeAtlas(clone(setting("atlas", {}) ?? {}));

/* Writes are throttled: many small edits (sliders) become one save. */
let pending = null;
export function saveAtlas(atlas, wait = 350) {
  if ( !game.user.isGM ) return Promise.resolve();
  pending ??= { timer: null, value: null, resolvers: [] };
  pending.value = atlas;
  const entry = pending;
  return new Promise(resolve => {
    entry.resolvers.push(resolve);
    if ( entry.timer ) return;
    entry.timer = setTimeout(() => flushAtlas(), wait);
  });
}

export async function flushAtlas() {
  const entry = pending;
  if ( !entry ) return;
  pending = null;
  clearTimeout(entry.timer);
  try {
    if ( game.user.isGM ) await game.settings.set(MODULE_ID, "atlas", compactAtlas(clone(entry.value)));
  } finally {
    entry.resolvers.forEach(r => r());
  }
}

export const hasPending = () => !!pending;
