/**
 * Lancer Stelar Map: the map window. Everybody looks (pan, zoom, details, ruler, signals); only the GM edits.
 * ApplicationV2 without templates: the shell is built once and then updated by hand, so the canvases,
 * the camera and the animations survive every edit.
 */
import { DEG, MODULE_ID, MODULE_TITLE, clamp, escapeHTML, fmt, now, randomSeed, rng, uid, userColor } from "./constants.mjs";
import { COMMON_FIELDS, DEFAULT_FACTIONS, ORBIT_CENTERS, POINT_TYPES, TYPES, baseRadius } from "./catalog.mjs";
import {
  flushAtlas, getAtlas, hasPending, mapTime, normalizeField, normalizeMap, normalizeObject, retime, saveAtlas, setting
} from "./store.mjs";
import { StarView } from "./render/view.mjs";
import { HINTS, TOOLS, atlasPanel, detailsPanel, distanceLine, inspector, mapPanel, palette, placesPanel, typeLabel } from "./panels.mjs";
import { emitDrag, emitFocus, emitOpen, emitPing, emitView } from "./broadcast.mjs";
import { generateField, generateSector, generateSystem, orbitSpeed, systemMapFor } from "./generator.mjs";
import { importStargazer } from "./importer.mjs";
import { describe, formatDistance, formatYears, measure } from "./travel.mjs";
import { anomalyName, gateName, nebulaName, planetName, stationName, systemName, word } from "./names.mjs";
import { guard, reportError } from "./errors.mjs";

const { ApplicationV2 } = foundry.applications.api;
const APP_ID = `${MODULE_ID}-janela`;
const PREFS_KEY = `${MODULE_ID}.prefs`;
const SPEED_K = { planet: 4300, moon: 900, station: 1200, gate: 2150, comet: 2600, fleet: 1500, ship: 1200, beacon: 1200, wreck: 1500, field: 2500, star: 2600, anomaly: 1800, neutron: 2600, blackhole: 2600 };
const PREFERRED_CENTER = {
  planet: ["star", "neutron", "blackhole"], belt: ["star", "neutron", "blackhole", "planet"], comet: ["star", "neutron", "blackhole"],
  moon: ["planet", "moon"], gate: ["star", "neutron", "blackhole", "planet"], station: ["planet", "moon", "gate", "star"],
  star: ["star", "blackhole", "neutron"]
};
const STRUCTURAL = new Set(["pick", "ref", "bool", "map", "faction", "seed"]);

const DEFAULT_PREFS = {
  lastMap: "", place: "planet:terrestre", autoOrbit: true, newHidden: false, announce: true,
  gen: { variant: "", pmin: 3, pmax: 8, gate: true, stations: true, count: 18 }
};

function loadPrefs() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") ?? {};
  } catch ( err ) {
    saved = {};
  }
  const prefs = structuredClone(DEFAULT_PREFS);
  for ( const [k, v] of Object.entries(saved) ) {
    if ( !(k in prefs) ) continue;
    if ( k === "gen" && v && typeof v === "object" ) Object.assign(prefs.gen, v);
    else if ( typeof v === typeof prefs[k] ) prefs[k] = v;
  }
  return prefs;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const normDeg = a => ((a % 360) + 360) % 360;
const slug = s => String(s ?? "mapa").normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "mapa";

function fieldSpec(type, key) {
  return [...COMMON_FIELDS, ...(TYPES[type]?.fields ?? [])].find(f => f.key === key);
}

/** Big things move only when already selected, so dragging across them still pans the map. */
const BIG = new Set(["region", "nebula", "field"]);

export class StarMapApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["lancer-stelar-map", "lsm-app"],
    window: { title: MODULE_TITLE, icon: "fa-solid fa-star", resizable: true },
    position: { width: 1280, height: 820 }
  };

  /* ---------------------------------------------------------------------------------------------- */
  /* Opening and remote events                                                                        */
  /* ---------------------------------------------------------------------------------------------- */

  static get instance() {
    return foundry.applications.instances.get(APP_ID) ?? null;
  }

  /** Open (or bring up) the window, optionally on a map / at a view. */
  static open({ mapId = null, view = null } = {}) {
    let app = StarMapApp.instance;
    if ( !app ) {
      const width = Math.min(1520, Math.max(760, window.innerWidth - 120));
      const height = Math.min(980, Math.max(520, window.innerHeight - 70));
      app = new StarMapApp({ position: { width, height, left: Math.max(10, (window.innerWidth - width) / 2), top: Math.max(10, (window.innerHeight - height) / 2) } });
      app.pending = { mapId, view };
      app.render({ force: true });
    }
    else {
      if ( app.minimized ) app.maximize?.();
      app.bringToFront?.();
      if ( mapId && app.view ) app.switchMap(mapId, { view });
      else if ( view && app.view ) app.view.flyTo(view);
    }
    return app;
  }

  static onSetting() {
    StarMapApp.instance?.onRemote();
  }

  static onSocket(kind, data, user) {
    const app = StarMapApp.instance;
    if ( kind === "open" ) {
      if ( game.user.isGM ) return;
      if ( app ) app.switchMap(data || app.atlas?.shown);
      else if ( setting("abrirJogadores", true) ) StarMapApp.open({ mapId: data || null });
      return;
    }
    if ( kind === "focus" && !game.user.isGM ) {
      const target = { x: data.x, y: data.y, zoom: data.zoom };
      if ( !app ) {
        if ( setting("abrirJogadores", true) ) StarMapApp.open({ mapId: data.map, view: target });
        return;
      }
      if ( !app.view ) {
        app.pending = { mapId: data.map, view: target };
        return;
      }
      if ( data.map !== app.mapId ) app.switchMap(data.map, { view: target });
      else app.view?.flyTo(target, 700);
      if ( data.id ) setTimeout(() => app.flashObject(data.id), 650);
      return;
    }
    if ( !app?.view ) return;
    if ( kind === "view" ) {
      if ( data.map === app.mapId && app.following && !game.user.isGM ) app.view.flyTo({ x: data.x, y: data.y, zoom: data.zoom }, 220);
    }
    else if ( kind === "ping" ) {
      if ( data.map === app.mapId ) app.view.ping(data.x, data.y, userColor(user), user?.name ?? "");
    }
    else if ( kind === "drag" ) {
      if ( data.map === app.mapId && !game.user.isGM ) {
        app.view.overrides.set(data.id, { x: data.x, y: data.y, orbit: data.orbit ?? null });
        app.view.dirty = true;
      }
    }
  }

  constructor(options = {}) {
    super(options);
    this.atlas = getAtlas();
    this.mapId = null;
    this.prefs = loadPrefs();
    this.ed = { tool: "select", tab: game.user.isGM ? "obj" : "places", mode: "edit", query: "" };
    this.selected = null;
    this.history = [];
    this.future = [];
    this.drag = null;
    this.pan = null;
    this.rulerDrag = false;
    this.broadcasting = false;
    this.following = true;
    this.openGroups = new Set();
    this.closedGroups = new Set();
    this.closedCats = new Set(["pequenos", "fenomenos", "anotacoes"]);
    this.editKey = null;
    this.lastEmit = 0;
    this.lastView = 0;
    this.shell = null;
    this.view = null;
  }

  get gm() {
    return game.user.isGM;
  }

  get editing() {
    return this.gm && this.ed.mode === "edit";
  }

  get map() {
    return this.atlas.maps[this.mapId] ?? null;
  }

  canSee(map) {
    if ( !map ) return false;
    return this.gm || map.players || map.id === this.atlas.shown;
  }

  savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch ( err ) { /* private mode */ }
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Rendering (built once)                                                                           */
  /* ---------------------------------------------------------------------------------------------- */

  async _renderHTML() {
    this.shell ??= this.buildShell();
    return this.shell;
  }

  _replaceHTML(result, content) {
    if ( result.parentElement !== content ) content.replaceChildren(result);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( this.view ) return;
    try {
      this.view = new StarView(this.shell.querySelector(".lsm-stage"), {
        anim: setting("animacoes", "full"),
        quality: Number(setting("qualidade", "1")) || 1,
        onView: cam => this.onViewChanged(cam)
      });
      this.view.setPrefs({ scan: setting("tela", true) });
      this.prefsHook = Hooks.on(`${MODULE_ID}.prefs`, () => this.view?.setPrefs({
        anim: setting("animacoes", "full"), quality: Number(setting("qualidade", "1")) || 1, scan: setting("tela", true)
      }));
      this.bindEvents();
      if ( this.gm && !this.atlas.order.length ) this.createDemo();
      const pend = this.pending ?? {};
      this.pending = null;
      let id = pend.mapId && this.canSee(this.atlas.maps[pend.mapId]) ? pend.mapId : null;
      if ( !id && this.gm ) id = this.atlas.maps[this.prefs.lastMap] ? this.prefs.lastMap : (this.atlas.shown || this.atlas.order[0]);
      if ( !id && !this.gm ) id = this.atlas.shown || null;
      requestAnimationFrame(() => this.switchMap(id, { view: pend.view }));
    } catch ( err ) {
      reportError(err, "abrir o mapa");
    }
  }

  async _onClose(options) {
    await super._onClose?.(options);
    if ( this.prefsHook !== undefined ) Hooks.off(`${MODULE_ID}.prefs`, this.prefsHook);
    this.view?.destroy();
    this.view = null;
    flushAtlas().catch(err => reportError(err, "salvar"));
  }

  buildShell() {
    const gm = this.gm;
    const el = document.createElement("div");
    el.className = `lsm-shell${gm ? " is-gm" : " is-player"}`;
    const btn = (act, icon, tip, extra = "") => `<button type="button" class="lsm-tb" data-act="${act}" data-tooltip="${tip}" aria-label="${tip}"${extra}><i class="${icon}"></i></button>`;
    const rail = Object.entries(TOOLS).filter(([, t]) => gm || !t.gm)
      .map(([k, t]) => `<button type="button" class="lsm-tool${t.gm ? " gm-only" : ""}" data-act="tool" data-tool="${k}" data-tooltip="${t.label} (${t.key})" aria-label="${t.label}"><i class="${t.icon}"></i></button>`).join("");
    const speeds = [0.25, 0.5, 1, 2, 5, 10].map(v => `<option value="${v}">${String(v).replace(".", ",")}×</option>`).join("");
    el.innerHTML = `
      <div class="lsm-top">
        <button type="button" class="lsm-back" data-act="back" data-tooltip="Voltar ao mapa de cima"><i class="fa-solid fa-chevron-left"></i> <span></span></button>
        <div class="lsm-title"><i class="fa-solid fa-star"></i> <span class="t-name"></span></div>
        ${gm ? `<div class="lsm-modes"><button type="button" data-act="mode" data-mode="edit"><i class="fa-solid fa-pen-ruler"></i> Editar</button><button type="button" data-act="mode" data-mode="view"><i class="fa-solid fa-eye"></i> Ver como jogador</button></div>
        ${btn("undo", "fa-solid fa-rotate-left", "Desfazer (Ctrl+Z)")}${btn("redo", "fa-solid fa-rotate-right", "Refazer (Ctrl+Y)")}` : ""}
        <div class="lsm-spacer"></div>
        ${gm ? `${btn("time-toggle", "fa-solid fa-pause", "Parar / soltar o tempo (órbitas)")}<select class="lsm-speed" data-act="speed" data-tooltip="Velocidade das órbitas">${speeds}</select>` : `<span class="lsm-paused" data-tooltip="O mestre parou o tempo"><i class="fa-solid fa-pause"></i></span>`}
        ${btn("zoom-out", "fa-solid fa-magnifying-glass-minus", "Afastar")}${btn("fit", "fa-solid fa-expand", "Ver tudo (F)")}${btn("zoom-in", "fa-solid fa-magnifying-glass-plus", "Aproximar")}
        ${gm ? btn("show", "fa-solid fa-display", "Mostrar este mapa aos jogadores") + btn("broadcast", "fa-solid fa-tower-broadcast", "Transmitir a minha câmera (os jogadores acompanham)") + btn("focus-all", "fa-solid fa-users-viewfinder", "Levar a vista de todos para cá") : btn("follow", "fa-solid fa-video", "Seguir a câmera do mestre")}
        ${btn("export-png", "fa-solid fa-image", "Salvar como imagem PNG")}
        ${btn("full", "fa-solid fa-up-right-and-down-left-from-center", "Ocupar a tela toda")}
      </div>
      <div class="lsm-body">
        <div class="lsm-rail">${rail}</div>
        <div class="lsm-stagebox">
          <div class="lsm-stage" tabindex="0" data-keyboard-focus="true"></div>
          <div class="lsm-hud"><span class="h-name"></span><span class="h-time"></span></div>
          <div class="lsm-frame"><i></i><i></i><i></i><i></i></div>
          <div class="lsm-nomap"><i class="fa-solid fa-satellite-dish"></i><p>O mestre ainda não mostrou nenhum mapa estelar.</p></div>
        </div>
        <div class="lsm-side">
          <div class="lsm-tabs">
            ${gm ? `<button type="button" data-act="tab" data-tab="obj">Objeto</button><button type="button" data-act="tab" data-tab="add">Adicionar</button><button type="button" data-act="tab" data-tab="map">Mapa</button><button type="button" data-act="tab" data-tab="atlas">Atlas</button>` : `<button type="button" data-act="tab" data-tab="info">Detalhes</button>`}
            <button type="button" data-act="tab" data-tab="places">Lugares</button>
            ${gm ? "" : `<button type="button" data-act="tab" data-tab="atlas">Mapas</button>`}
          </div>
          <div class="lsm-pane" data-keep-scroll></div>
        </div>
      </div>
      <div class="lsm-status"><span class="s-hint"></span><span class="s-hover"></span><span class="s-coord"></span><span class="s-zoom"></span><span class="s-save"></span></div>`;
    return el;
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Maps                                                                                             */
  /* ---------------------------------------------------------------------------------------------- */

  createDemo() {
    const sector = generateSector(20261127, { count: 16, factions: DEFAULT_FACTIONS, name: "Setor Exemplo" });
    const sm = this.addMap({ ...sector, name: "Setor Exemplo (gerado)" }, { switchTo: false, save: false });
    const star = sm.objects.filter(o => o.type === "star").sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];
    if ( star ) {
      const sys = systemMapFor(star);
      const m = this.addMap({ ...sys, parent: sm.id, players: false }, { switchTo: false, save: false });
      star.link = m.id;
      this.prefs.lastMap = m.id;
    }
    this.save();
  }

  /** Add a map to the atlas (normalised) and optionally open it. */
  addMap(partial, { switchTo = true, save = true } = {}) {
    const id = uid("m");
    const map = normalizeMap({ factions: DEFAULT_FACTIONS, ...partial, id, created: Date.now(), time: { rate: 1, paused: false, t0: 0, anchor: now() } }, id);
    this.atlas.maps[id] = map;
    this.atlas.order.push(id);
    if ( save ) this.save();
    if ( switchTo ) this.switchMap(id);
    return map;
  }

  switchMap(id, { view = null } = {}) {
    if ( !this.view ) return;
    const map = this.atlas.maps[id];
    if ( !map || !this.canSee(map) ) {
      this.mapId = null;
      this.view.setMap(null);
      this.renderAll();
      return;
    }
    const changed = id !== this.mapId;
    this.mapId = id;
    if ( changed ) {
      this.selected = null;
      this.history = [];
      this.future = [];
      this.view.ruler = null;
      this.view.draft = null;
      this.draft = null;
    }
    if ( this.gm ) {
      this.prefs.lastMap = id;
      this.savePrefs();
    }
    this.view.setMap(map, { showHidden: this.editing });
    this.view.selection = new Set(this.selected ? [this.selected] : []);
    if ( view && Number.isFinite(view.zoom) ) this.view.flyTo(view, 0);
    else if ( changed ) {
      if ( map.view ) this.view.flyTo(map.view, 0);
      else this.view.fit(0);
    }
    this.renderAll();
  }

  onRemote() {
    const incoming = getAtlas();
    if ( this.gm && incoming.rev <= this.atlas.rev ) return;
    const prevShown = this.atlas.shown;
    this.atlas = incoming;
    if ( !this.view ) return;
    if ( !this.gm && incoming.shown && incoming.shown !== prevShown ) {
      this.switchMap(incoming.shown);
      return;
    }
    const map = this.map;
    if ( !map || !this.canSee(map) ) {
      this.switchMap(this.gm ? incoming.order[0] : incoming.shown);
      return;
    }
    if ( this.selected && !map.objects.some(o => o.id === this.selected) ) this.selected = null;
    this.view.setMap(map, { showHidden: this.editing });
    this.view.selection = new Set(this.selected ? [this.selected] : []);
    this.renderAll({ keepFocus: true });
  }

  save() {
    this.atlas.rev = (this.atlas.rev ?? 0) + 1;
    saveAtlas(this.atlas).then(() => this.renderStatus());
    this.renderStatus();
  }

  /** After an in-place change of the current map. */
  touch({ panel = false, history = false } = {}) {
    if ( history ) this.pushHistory();
    if ( this.view && this.map ) {
      this.view.setMap(this.map, { showHidden: this.editing });
      this.view.selection = new Set(this.selected ? [this.selected] : []);
    }
    this.save();
    if ( panel ) this.renderPanel();
    this.renderChrome();
  }

  pushHistory(snapshot = null) {
    if ( !this.map ) return;
    this.history.push(snapshot ?? JSON.stringify(this.map));
    if ( this.history.length > 60 ) this.history.shift();
    this.future = [];
  }

  undo(redo = false) {
    const from = redo ? this.future : this.history;
    const to = redo ? this.history : this.future;
    if ( !from.length || !this.map ) return;
    to.push(JSON.stringify(this.map));
    const map = normalizeMap(JSON.parse(from.pop()), this.mapId);
    map.time = this.map.time;
    this.atlas.maps[this.mapId] = map;
    if ( this.selected && !map.objects.some(o => o.id === this.selected) ) this.selected = null;
    this.touch({ panel: true });
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Chrome                                                                                           */
  /* ---------------------------------------------------------------------------------------------- */

  renderAll({ keepFocus = false } = {}) {
    this.renderChrome();
    this.renderPanel({ keepFocus });
    this.renderStatus();
  }

  renderChrome() {
    const el = this.shell;
    if ( !el ) return;
    const map = this.map;
    el.classList.toggle("is-editing", this.editing);
    el.classList.toggle("no-map", !map);
    const title = map ? `${MODULE_TITLE}: ${map.name}` : MODULE_TITLE;
    el.querySelector(".t-name").textContent = map?.name ?? MODULE_TITLE;
    try {
      const t = this.window?.title;
      if ( t instanceof HTMLElement ) t.textContent = title;
    } catch ( err ) { /* cosmetic */ }
    const parent = map?.parent ? this.atlas.maps[map.parent] : null;
    const back = el.querySelector(".lsm-back");
    back.hidden = !(parent && this.canSee(parent));
    if ( parent ) back.querySelector("span").textContent = parent.name;
    for ( const b of el.querySelectorAll("[data-act=tool]") ) b.classList.toggle("is-on", b.dataset.tool === this.ed.tool);
    for ( const b of el.querySelectorAll("[data-act=mode]") ) b.classList.toggle("is-on", b.dataset.mode === this.ed.mode);
    for ( const b of el.querySelectorAll(".lsm-tabs [data-act=tab]") ) b.classList.toggle("is-on", b.dataset.tab === this.ed.tab);
    el.querySelector("[data-act=undo]")?.toggleAttribute("disabled", !this.history.length);
    el.querySelector("[data-act=redo]")?.toggleAttribute("disabled", !this.future.length);
    el.querySelector("[data-act=show]")?.classList.toggle("is-on", !!map && this.atlas.shown === map.id);
    el.querySelector("[data-act=broadcast]")?.classList.toggle("is-on", this.broadcasting);
    el.querySelector("[data-act=follow]")?.classList.toggle("is-on", this.following);
    const paused = !!map?.time.paused;
    const tt = el.querySelector("[data-act=time-toggle] i");
    if ( tt ) tt.className = paused ? "fa-solid fa-play" : "fa-solid fa-pause";
    el.querySelector("[data-act=time-toggle]")?.classList.toggle("is-on", paused);
    const sp = el.querySelector(".lsm-speed");
    if ( sp && map ) sp.value = String(map.time.rate);
    const pz = el.querySelector(".lsm-paused");
    if ( pz ) pz.hidden = !paused;
    const hud = el.querySelector(".lsm-hud");
    hud.hidden = !map?.style.hud;
    el.querySelector(".h-name").textContent = map ? `◆ ${map.name.toUpperCase()}` : "";
    el.querySelector(".h-time").textContent = paused ? "TEMPO PARADO" : (map && map.time.rate !== 1 ? `TEMPO ×${String(map.time.rate).replace(".", ",")}` : "");
    el.querySelector(".lsm-frame").hidden = !map?.style.hud;
  }

  renderStatus(hint = null) {
    const el = this.shell;
    if ( !el ) return;
    const tool = this.ed.tool;
    el.querySelector(".s-hint").textContent = hint ?? (tool === "select" && !this.editing ? HINTS.selectPlayer : HINTS[tool] ?? "");
    const z = this.view?.cam.zoom ?? 1;
    el.querySelector(".s-zoom").textContent = `zoom ${fmt(z, z < 1 ? 3 : 2)}`;
    el.querySelector(".s-save").textContent = this.gm && hasPending() ? "salvando…" : "";
  }

  renderPanel({ keepFocus = false } = {}) {
    const pane = this.shell?.querySelector(".lsm-pane");
    if ( !pane ) return;
    const map = this.map;
    const active = document.activeElement;
    const focusSearch = keepFocus && active?.classList?.contains("lsm-search") && pane.contains(active);
    const caret = focusSearch ? active.selectionStart : 0;
    const scroll = pane.scrollTop;
    let tab = this.ed.tab;
    if ( !this.gm && !["info", "places", "atlas"].includes(tab) ) tab = this.ed.tab = "places";
    if ( this.gm && tab === "info" ) tab = this.ed.tab = "obj";
    let html = "";
    if ( !map && tab !== "atlas" ) html = `<div class="lsm-empty"><p>${this.gm ? "Crie ou abra um mapa na aba Atlas." : "Nenhum mapa aberto."}</p></div>`;
    else if ( tab === "obj" ) {
      const o = this.selectedObject();
      html = this.editing ? inspector(o, this.ctx()) : detailsPanel(o, map, { ...this.ctx(), distance: this.distanceFromShip(o) });
    }
    else if ( tab === "info" ) html = detailsPanel(this.selectedObject(), map, { ...this.ctx(), distance: this.distanceFromShip(this.selectedObject()) });
    else if ( tab === "add" ) html = palette(this.ctx());
    else if ( tab === "map" ) html = mapPanel(map, this.ctx());
    else if ( tab === "atlas" ) html = this.gm ? atlasPanel(this.atlas, this.ctx()) : this.playerAtlas();
    else html = placesPanel(map, this.ctx());
    pane.innerHTML = html;
    pane.scrollTop = scroll;
    if ( focusSearch ) {
      const s = pane.querySelector(".lsm-search");
      s?.focus();
      s?.setSelectionRange(caret, caret);
    }
    this.renderChrome();
  }

  playerAtlas() {
    const maps = this.atlas.order.map(id => this.atlas.maps[id]).filter(m => m && this.canSee(m));
    if ( !maps.length ) return `<div class="lsm-empty"><p>Nenhum mapa liberado.</p></div>`;
    return `<div class="lsm-maplist">${maps.map(m => `<div class="lsm-maprow${m.id === this.mapId ? " is-cur" : ""}"><button type="button" class="lsm-mapname" data-act="open-map" data-mid="${escapeHTML(m.id)}"><i class="fa-solid fa-map"></i> <span>${escapeHTML(m.name)}</span>${m.id === this.atlas.shown ? "<small><b>mostrado pelo mestre</b></small>" : ""}</button></div>`).join("")}</div>`;
  }

  ctx() {
    return {
      map: this.map, atlas: this.atlas, mapId: this.mapId, gm: this.gm, showHidden: this.editing,
      selected: this.selected, query: this.ed.query, place: this.prefs.place, prefs: this.prefs, gen: this.prefs.gen,
      openGroups: this.openGroups, closedGroups: this.closedGroups, closedCats: this.closedCats,
      journalName: uuid => {
        try {
          return globalThis.fromUuidSync?.(uuid)?.name ?? uuid;
        } catch ( err ) {
          return uuid;
        }
      }
    };
  }

  selectedObject() {
    return this.map?.objects.find(o => o.id === this.selected) ?? null;
  }

  obj(id) {
    return this.map?.objects.find(o => o.id === id) ?? null;
  }

  select(id, { tab = true } = {}) {
    this.selected = id;
    if ( this.view ) this.view.selection = new Set(id ? [id] : []);
    if ( this.view ) this.view.dirty = true;
    if ( id && tab ) this.ed.tab = this.gm ? "obj" : "info";
    this.renderPanel();
  }

  setTool(tool) {
    if ( !TOOLS[tool] ) return;
    if ( TOOLS[tool].gm && !this.editing ) return;
    if ( tool === "travel" ) {
      const o = this.selectedObject();
      if ( !o || !["ship", "fleet"].includes(o.type) ) {
        ui.notifications.warn(`${MODULE_TITLE}: selecione primeiro uma nave do grupo ou uma frota.`);
        return;
      }
    }
    this.ed.tool = tool;
    this.draft = null;
    if ( this.view ) {
      this.view.draft = null;
      this.view.travelPreview = null;
      this.view.snap = null;
      if ( tool !== "ruler" ) this.view.ruler = null;
      this.view.dirty = true;
    }
    if ( tool === "add" && this.gm ) this.ed.tab = "add";
    this.renderChrome();
    if ( tool === "add" ) this.renderPanel();
    this.renderStatus();
    this.stage?.focus();
  }

  onViewChanged(cam) {
    this.renderStatus();
    if ( this.gm && this.broadcasting && this.mapId ) {
      const t = performance.now();
      if ( t - this.lastView > 90 ) {
        this.lastView = t;
        emitView(this.mapId, cam);
      }
      else {
        clearTimeout(this.viewTimer);
        this.viewTimer = setTimeout(() => emitView(this.mapId, this.view.cam), 100);
      }
    }
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Events                                                                                           */
  /* ---------------------------------------------------------------------------------------------- */

  bindEvents() {
    const el = this.shell;
    this.stage = el.querySelector(".lsm-stage");
    el.addEventListener("click", guard(ev => this.onClick(ev), "clique"));
    el.addEventListener("input", guard(ev => this.onInput(ev, false), "editar"));
    el.addEventListener("change", guard(ev => this.onInput(ev, true), "editar"));
    el.addEventListener("toggle", ev => {
      const d = ev.target;
      if ( !(d instanceof HTMLDetailsElement) ) return;
      if ( d.dataset.group ) {
        if ( d.open ) {
          this.openGroups.add(d.dataset.group);
          this.closedGroups.delete(d.dataset.group);
        }
        else {
          this.openGroups.delete(d.dataset.group);
          this.closedGroups.add(d.dataset.group);
        }
      }
      if ( d.dataset.cat ) d.open ? this.closedCats.delete(d.dataset.cat) : this.closedCats.add(d.dataset.cat);
    }, true);
    const s = this.stage;
    s.addEventListener("pointerdown", guard(ev => this.onPointerDown(ev), "mapa"));
    s.addEventListener("pointermove", guard(ev => this.onPointerMove(ev), "mapa"));
    s.addEventListener("pointerup", guard(ev => this.onPointerUp(ev), "mapa"));
    s.addEventListener("pointercancel", guard(ev => this.onPointerUp(ev), "mapa"));
    s.addEventListener("pointerleave", () => {
      if ( this.view && !this.drag && !this.pan ) {
        this.view.hover = null;
        this.view.dirty = true;
      }
    });
    s.addEventListener("dblclick", guard(ev => this.onDblClick(ev), "mapa"));
    s.addEventListener("wheel", guard(ev => this.onWheel(ev), "zoom"), { passive: false });
    s.addEventListener("contextmenu", ev => ev.preventDefault());
    s.addEventListener("keydown", guard(ev => this.onKey(ev), "teclado"));
    s.addEventListener("dragover", ev => ev.preventDefault());
    s.addEventListener("drop", guard(ev => this.onDrop(ev, true), "soltar"));
    el.querySelector(".lsm-side").addEventListener("dragover", ev => ev.preventDefault());
    el.querySelector(".lsm-side").addEventListener("drop", guard(ev => this.onDrop(ev, false), "soltar"));
  }

  local(ev) {
    const r = this.stage.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }

  onClick(ev) {
    const b = ev.target.closest("[data-act]");
    if ( !b || !this.shell.contains(b) ) return;
    if ( b.tagName === "SELECT" || b.tagName === "INPUT" ) return;
    const act = b.dataset.act;
    const map = this.map;
    const o = this.selectedObject();
    switch ( act ) {
      case "tool": return this.setTool(b.dataset.tool);
      case "mode":
        this.ed.mode = b.dataset.mode;
        if ( !this.editing && TOOLS[this.ed.tool]?.gm ) this.ed.tool = "select";
        this.view?.setMap(map, { showHidden: this.editing });
        return this.renderAll();
      case "tab":
        this.ed.tab = b.dataset.tab;
        return this.renderPanel();
      case "undo": return this.undo(false);
      case "redo": return this.undo(true);
      case "zoom-in": return this.view?.zoomAt(this.view.cssW / 2, this.view.cssH / 2, 1.4);
      case "zoom-out": return this.view?.zoomAt(this.view.cssW / 2, this.view.cssH / 2, 1 / 1.4);
      case "fit": return this.view?.fit();
      case "full": return this.toggleFull();
      case "back": return map?.parent && this.switchMap(map.parent);
      case "show": return map && this.showToPlayers(map.id);
      case "broadcast":
        this.broadcasting = !this.broadcasting;
        if ( this.broadcasting && this.view && map ) emitView(map.id, this.view.cam);
        ui.notifications.info(`${MODULE_TITLE}: ${this.broadcasting ? "os jogadores que seguem a câmera agora veem o que você vê." : "câmera própria de novo."}`);
        return this.renderChrome();
      case "focus-all":
        if ( map && this.view ) {
          emitFocus(map.id, this.view.cam);
          ui.notifications.info(`${MODULE_TITLE}: vista enviada a todos.`);
        }
        return;
      case "follow":
        this.following = !this.following;
        return this.renderChrome();
      case "time-toggle":
        if ( !map ) return;
        retime(map, now(), { paused: !map.time.paused });
        return this.touch({ panel: this.ed.tab === "map" });
      case "export-png": return this.exportPNG();
      case "place":
        this.prefs.place = b.dataset.key;
        this.savePrefs();
        this.setTool("add");
        return this.renderPanel();
      case "center": {
        if ( !o || !this.view ) return;
        const p = this.objectPos(o);
        if ( p ) this.view.flyTo({ x: p[0], y: p[1], zoom: this.focusZoom(o) });
        return;
      }
      case "spot": {
        if ( !o || !map || !this.view ) return;
        const p = this.objectPos(o);
        if ( !p ) return;
        const target = { x: p[0], y: p[1], zoom: this.focusZoom(o) };
        this.view.flyTo(target);
        emitFocus(map.id, target, o.id);
        setTimeout(() => this.flashObject(o.id), 650);
        if ( this.atlas.shown !== map.id ) ui.notifications.warn(`${MODULE_TITLE}: este mapa não é o mostrado aos jogadores; quem não estiver nele só vê se o mapa for aberto a eles.`);
        return;
      }
      case "duplicate": return o && this.duplicate(o);
      case "delete": return o && this.deleteObject(o);
      case "system-map": return o && this.systemMap(o);
      case "open-link": return o?.link && this.openLink(o);
      case "clear-trail":
        if ( !o ) return;
        this.pushHistory();
        o.path = [];
        return this.touch({ panel: true });
      case "flip-route":
        if ( !o ) return;
        this.pushHistory();
        [o.a, o.b] = [o.b, o.a];
        o.pts = [o.pts[2], o.pts[3], o.pts[0], o.pts[1]];
        o.mid = [];
        return this.touch({ panel: true });
      case "reset": {
        if ( !o ) return;
        this.pushHistory();
        const key = b.dataset.path;
        const f = fieldSpec(o.type, key);
        o[key] = key === "journal" ? "" : (f?.def ?? null);
        return this.touch({ panel: true });
      }
      case "reroll":
        if ( !o ) return;
        this.pushHistory();
        o.seed = randomSeed();
        return this.touch({ panel: true });
      case "kepler":
        if ( !o?.orbit ) return;
        this.pushHistory();
        o.orbit.s = Math.sign(o.orbit.s || 1) * orbitSpeed(o.orbit.r, SPEED_K[o.type] ?? 2000);
        this.reanchorOrbit(o);
        return this.touch({ panel: true });
      case "reverse":
        if ( !o?.orbit ) return;
        this.pushHistory();
        o.orbit.s = -o.orbit.s;
        this.reanchorOrbit(o);
        return this.touch({ panel: true });
      case "open-journal": return this.openJournal(b.dataset.uuid);
      case "save-view":
        if ( !map || !this.view ) return;
        map.view = { ...this.view.cam };
        ui.notifications.info(`${MODULE_TITLE}: vista inicial salva.`);
        return this.touch();
      case "reroll-sky":
        if ( !map ) return;
        map.style.seed = randomSeed();
        return this.touch();
      case "pick-image": return this.pickImage();
      case "add-faction":
        if ( !map ) return;
        this.pushHistory();
        map.factions.push({ id: uid("f"), name: "Nova facção", color: "#9aa6b2" });
        return this.touch({ panel: true });
      case "del-faction": {
        if ( !map ) return;
        const id = b.closest("[data-fid]")?.dataset.fid;
        this.pushHistory();
        map.factions = map.factions.filter(f => f.id !== id);
        for ( const x of map.objects ) if ( x.faction === id ) x.faction = "";
        return this.touch({ panel: true });
      }
      case "reset-factions":
        if ( !map ) return;
        this.pushHistory();
        for ( const f of DEFAULT_FACTIONS ) {
          const cur = map.factions.find(x => x.id === f.id);
          if ( cur ) Object.assign(cur, f);
          else map.factions.push({ ...f });
        }
        return this.touch({ panel: true });
      case "export-map": return map && this.download(`${slug(map.name)}.json`, { lancerStelarMap: 1, map });
      case "export-atlas": return this.download(`atlas-estelar-${slug(game.world?.title ?? "mundo")}.json`, { lancerStelarMap: 1, atlas: this.atlas });
      case "open-map": return this.switchMap(b.dataset.mid);
      case "show-map": return this.showToPlayers(b.dataset.mid);
      case "dup-map": return this.duplicateMap(b.dataset.mid);
      case "del-map": return this.deleteMap(b.dataset.mid);
      case "new-map":
        return this.addMap({ name: "Mapa novo", kind: "livre", scale: { unit: "al", per: 100 }, objects: [], view: { x: 0, y: 0, zoom: 1 } });
      case "new-system": return this.newSystemMap();
      case "gen-sector": return this.newSectorMap();
      case "gen-field": {
        if ( !map || !this.view ) return;
        const c = this.view.cam;
        this.pushHistory();
        const objs = generateField(randomSeed(), { cx: c.x, cy: c.y, r: Math.round(70 / c.zoom) }).map(normalizeObject).filter(Boolean);
        map.objects.push(...objs);
        this.selected = objs[0]?.id ?? null;
        return this.touch({ panel: true });
      }
      case "import-stargazer": return this.importFile("stargazer");
      case "import-json": return this.importFile("json");
      case "goto": {
        const id = b.dataset.id;
        const target = this.obj(id);
        if ( !target || !this.view ) return;
        this.select(id, { tab: false });
        const p = this.objectPos(target);
        if ( p ) this.view.flyTo({ x: p[0], y: p[1], zoom: this.focusZoom(target) });
        return;
      }
      default:
        return;
    }
  }

  onInput(ev, final) {
    const el = ev.target;
    if ( !(el instanceof HTMLElement) || !this.shell.contains(el) ) return;
    const map = this.map;
    if ( el.classList.contains("lsm-search") ) {
      this.ed.query = el.value;
      return this.renderPanel({ keepFocus: true });
    }
    if ( el.dataset.act === "speed" ) {
      if ( !final || !map ) return;
      retime(map, now(), { rate: Number(el.value) || 1 });
      return this.touch({ panel: this.ed.tab === "map" });
    }
    if ( el.dataset.pref ) {
      this.prefs[el.dataset.pref] = el.checked;
      return this.savePrefs();
    }
    if ( el.dataset.gen ) {
      const k = el.dataset.gen;
      this.prefs.gen[k] = el.type === "checkbox" ? el.checked : (el.type === "number" ? Number(el.value) : el.value);
      return this.savePrefs();
    }
    if ( !this.editing || !map ) return;
    if ( el.dataset.path ) return this.onFieldInput(el, final);
    if ( el.dataset.orbit ) return this.onOrbitInput(el, final);
    if ( el.dataset.map ) return this.onMapInput(el, final);
    if ( el.dataset.faction ) {
      const f = map.factions.find(x => x.id === el.closest("[data-fid]")?.dataset.fid);
      if ( !f ) return;
      this.beginEdit(`faction-${f.id}`);
      if ( el.dataset.faction === "color" ) f.color = el.value;
      else f.name = el.value.slice(0, 80) || "Facção";
      this.view.dirty = true;
      this.save();
      if ( final ) this.endEdit();
    }
  }

  beginEdit(key) {
    if ( this.editKey === key ) return;
    this.editKey = key;
    this.pushHistory();
    this.renderChrome();
  }

  endEdit() {
    this.editKey = null;
  }

  syncTwin(el) {
    const label = el.closest("label");
    if ( !label ) return;
    for ( const twin of label.querySelectorAll("input") ) if ( twin !== el && twin.type !== "checkbox" ) twin.value = el.value;
  }

  onFieldInput(el, final) {
    const o = this.selectedObject();
    if ( !o ) return;
    const key = el.dataset.path;
    const f = fieldSpec(o.type, key);
    if ( !f ) return;
    if ( !final && STRUCTURAL.has(f.kind) ) return;
    let raw;
    if ( f.kind === "bool" ) raw = el.checked;
    else if ( f.kind === "num" || f.kind === "seed" ) raw = el.value === "" ? null : Number(el.value);
    else raw = el.value;
    this.beginEdit(`${o.id}.${key}`);
    o[key] = key === "seed" ? Math.max(1, Math.floor(Number(raw) || 1)) : normalizeField(f, raw);
    this.syncTwin(el);
    if ( key === "name" ) {
      const head = this.shell.querySelector(".lsm-insp-head b");
      if ( head ) head.textContent = o.name || typeLabel(o);
    }
    this.view.dirty = true;
    if ( final ) {
      this.endEdit();
      this.touch({ panel: STRUCTURAL.has(f.kind) || key === "variant" || key === "rings" });
    }
    else this.save();
  }

  /** Keep the body where it is when its orbit speed or centre changes. */
  reanchorOrbit(o, pos = null) {
    const map = this.map;
    if ( !o.orbit || !map ) return;
    const t = mapTime(map, now());
    const c = this.view.posOf(o.orbit.p);
    const p = pos ?? this.view.posOf(o.id);
    if ( !c || !p ) return;
    const ang = Math.atan2(p[1] - c[1], p[0] - c[0]) / DEG;
    o.orbit.a = Math.round(normDeg(ang - o.orbit.s * t) * 100) / 100;
  }

  /** Smallest orbit that keeps a body outside the surface of its centre (as drawn). */
  minOrbit(o, parentId) {
    const parent = this.obj(parentId);
    if ( !parent ) return 0.5;
    const scale = this.map?.style.bodyScale ?? 1;
    const pr = ["nebula", "field", "belt", "label"].includes(parent.type) ? 0 : baseRadius(parent) * scale;
    const or = ["nebula", "field", "belt", "label"].includes(o.type) ? 0 : baseRadius(o) * scale;
    return Math.max(0.5, (pr + or) * 1.25);
  }

  attachOrbit(o, parentId, pos) {
    const map = this.map;
    const c = this.view.posOf(parentId);
    if ( !c ) return;
    const r = Math.max(this.minOrbit(o, parentId), Math.round(dist(pos, c) * 100) / 100);
    const s = orbitSpeed(r, SPEED_K[o.type] ?? 2000) * (o.type === "comet" ? -1 : 1);
    o.orbit = { p: parentId, r, a: 0, s };
    if ( map ) this.reanchorOrbit(o, pos);
  }

  onOrbitInput(el, final) {
    const o = this.selectedObject();
    if ( !o ) return;
    const key = el.dataset.orbit;
    if ( key === "p" ) {
      if ( !final ) return;
      this.pushHistory();
      const pos = this.view.posOf(o.id) ?? [o.x ?? 0, o.y ?? 0];
      if ( !el.value ) {
        o.orbit = null;
        o.x = Math.round(pos[0] * 100) / 100;
        o.y = Math.round(pos[1] * 100) / 100;
      }
      else this.attachOrbit(o, el.value, pos);
      return this.touch({ panel: true });
    }
    if ( !o.orbit ) return;
    const v = Number(el.value);
    if ( !Number.isFinite(v) ) return;
    this.beginEdit(`${o.id}.orbit.${key}`);
    if ( key === "s" ) {
      const pos = this.view.posOf(o.id);
      o.orbit.s = clamp(v, -720, 720);
      this.reanchorOrbit(o, pos);
    }
    else if ( key === "r" ) o.orbit.r = Math.max(0, v);
    else if ( key === "a" ) o.orbit.a = normDeg(v);
    this.syncTwin(el);
    this.view.dirty = true;
    if ( final ) {
      this.endEdit();
      this.touch();
    }
    else this.save();
  }

  onMapInput(el, final) {
    const map = this.map;
    const path = el.dataset.map;
    const kind = el.dataset.kind;
    let v = kind === "bool" ? el.checked : (kind === "num" ? Number(el.value) : el.value);
    if ( kind === "num" && !Number.isFinite(v) ) return;
    if ( (kind === "pick" || kind === "bool") && !final ) return;
    this.beginEdit(`map.${path}`);
    this.syncTwin(el);
    if ( path === "time.rate" ) retime(map, now(), { rate: v });
    else if ( path === "time.paused" ) retime(map, now(), { paused: v });
    else if ( path === "scale.speedPreset" ) {
      if ( v !== "custom" ) map.scale.speed = Number(v);
    }
    else {
      const keys = path.split(".");
      const last = keys.pop();
      const target = keys.reduce((obj, k2) => obj[k2], map);
      if ( last === "name" ) v = String(v).slice(0, 120) || "Mapa sem nome";
      target[last] = v;
    }
    // re-normalise to clamp the values
    const norm = normalizeMap(map, map.id);
    map.style = norm.style;
    map.scale = norm.scale;
    map.time = norm.time;
    map.kind = norm.kind;
    map.players = norm.players;
    map.name = norm.name;
    this.view.setMap(map, { showHidden: this.editing });
    this.renderChrome();
    if ( final ) {
      this.endEdit();
      this.touch({ panel: kind === "pick" || path === "scale.speedPreset" || path === "scale.unit" });
    }
    else this.save();
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Pointer                                                                                          */
  /* ---------------------------------------------------------------------------------------------- */

  onPointerDown(ev) {
    if ( !this.view || !this.map ) return;
    this.stage.focus();
    const [cx, cy] = this.local(ev);
    const world = this.view.toWorld(cx, cy);
    this.down = { cx, cy, moved: false };
    if ( ev.button === 1 || ev.button === 2 ) {
      this.pan = { cx, cy, empty: false };
      this.stage.setPointerCapture(ev.pointerId);
      return;
    }
    if ( ev.button !== 0 ) return;
    let tool = this.ed.tool;
    if ( TOOLS[tool]?.gm && !this.editing ) tool = "select";
    const hit = this.view.hit(cx, cy);
    switch ( tool ) {
      case "select":
        if ( hit ) {
          const was = this.selected === hit.id;
          if ( !was ) this.select(hit.id);
          if ( this.editing && (!BIG.has(hit.type) || was) ) this.startDrag(hit, world);
          else this.pan = { cx, cy, empty: false };
        }
        else this.pan = { cx, cy, empty: true };
        break;
      case "add": this.placeObject(world, ev); break;
      case "region": this.regionClick(world, cx, cy); break;
      case "route": this.routeClick(world, hit, ev); break;
      case "label": this.createLabel(world); break;
      case "gen": this.generateAt(world); break;
      case "travel": this.travelTo(world, hit); break;
      case "ruler": {
        const a = this.snapPoint(world, hit);
        this.view.ruler = { a: a.p, b: a.p, aId: a.id, bId: a.id, label: "" };
        this.rulerDrag = true;
        break;
      }
      case "ping": this.doPing(world); break;
      default: break;
    }
    this.stage.setPointerCapture(ev.pointerId);
  }

  onPointerMove(ev) {
    if ( !this.view || !this.map ) return;
    const [cx, cy] = this.local(ev);
    const world = this.view.toWorld(cx, cy);
    const map = this.map;
    const per = map.scale.per || 1;
    this.shell.querySelector(".s-coord").textContent = `${fmt(world[0] / per, 2)} · ${fmt(world[1] / per, 2)} ${map.scale.unit === "ua" ? "UA" : map.scale.unit}`;
    if ( this.down && Math.hypot(cx - this.down.cx, cy - this.down.cy) > 3 ) this.down.moved = true;
    if ( this.pan ) {
      if ( this.down?.moved ) {
        this.view.panCss(cx - this.pan.cx, cy - this.pan.cy);
        this.pan.cx = cx;
        this.pan.cy = cy;
        if ( !this.gm && this.following ) {
          this.following = false;
          this.renderChrome();
        }
      }
      return;
    }
    if ( this.drag ) return this.moveDrag(world, ev);
    if ( this.rulerDrag && this.view.ruler ) {
      const hit = this.view.hit(cx, cy);
      const b = this.snapPoint(world, hit);
      this.view.ruler.b = b.p;
      this.view.ruler.bId = b.id;
      this.view.ruler.label = this.rulerLabel(this.view.ruler);
      this.view.dirty = true;
      return;
    }
    const hit = this.view.hit(cx, cy);
    const hid = hit?.id ?? null;
    if ( hid !== this.view.hover ) {
      this.view.hover = hid;
      this.view.dirty = true;
      const unknown = hit && !this.editing && hit.unknown;
      this.shell.querySelector(".s-hover").textContent = hit ? (unknown ? "Sinal desconhecido" : `${hit.name || typeLabel(hit)} · ${typeLabel(hit)}`) : "";
      this.stage.style.cursor = hit && ["select", "travel", "route", "ruler"].includes(this.ed.tool) ? "pointer" : "";
    }
    if ( this.draft ) {
      this.view.draft = { ...this.draft, cursor: world };
      this.view.dirty = true;
    }
    if ( this.ed.tool === "travel" ) {
      const o = this.selectedObject();
      const from = o ? this.view.posOf(o.id) : null;
      if ( from ) {
        const to = hit && hit.id !== o.id && POINT_TYPES.has(hit.type) ? this.view.posOf(hit.id) ?? world : world;
        const blink = this.isBlinkLeg(o, hit);
        this.view.travelPreview = { from, to, label: `${hit && hit.id !== o.id ? `${hit.name || typeLabel(hit)} · ` : ""}${describe(measure(map, dist(from, to), { blink }))}` };
        this.view.dirty = true;
      }
    }
  }

  onPointerUp(ev) {
    if ( !this.view ) return;
    try {
      this.stage.releasePointerCapture(ev.pointerId);
    } catch ( err ) { /* not captured */ }
    if ( this.pan ) {
      if ( this.pan.empty && !this.down?.moved && this.ed.tool === "select" && this.selected ) this.select(null);
      this.pan = null;
    }
    if ( this.drag ) this.endDrag(ev);
    this.rulerDrag = false;
    this.down = null;
  }

  onDblClick(ev) {
    if ( !this.view || !this.map ) return;
    const [cx, cy] = this.local(ev);
    const hit = this.view.hit(cx, cy);
    if ( this.ed.tool === "region" && this.draft?.pts?.length >= 3 ) return this.finishRegion();
    if ( hit?.link && this.ed.tool === "select" ) return this.openLink(hit);
    if ( !hit && this.ed.tool === "select" ) this.doPing(this.view.toWorld(cx, cy));
  }

  onWheel(ev) {
    if ( !this.view ) return;
    ev.preventDefault();
    const [cx, cy] = this.local(ev);
    const dy = ev.deltaMode === 1 ? ev.deltaY * 40 : ev.deltaY;
    this.view.zoomAt(cx, cy, Math.exp(-dy * 0.0015));
    if ( !this.gm && this.following ) {
      this.following = false;
      this.renderChrome();
    }
  }

  onKey(ev) {
    const key = ev.key;
    const ctrl = ev.ctrlKey || ev.metaKey;
    let handled = true;
    if ( ctrl && (key === "z" || key === "Z") && this.editing ) this.undo(ev.shiftKey);
    else if ( ctrl && (key === "y" || key === "Y") && this.editing ) this.undo(true);
    else if ( key === "Escape" ) {
      if ( this.draft ) {
        this.draft = null;
        this.view.draft = null;
      }
      else if ( this.ed.tool !== "select" ) this.setTool("select");
      else if ( this.view.ruler ) this.view.ruler = null;
      else if ( this.selected ) this.select(null);
      this.view.dirty = true;
    }
    else if ( key === "Enter" && this.draft?.kind === "region" ) this.finishRegion();
    else if ( (key === "Delete" || key === "Backspace") && this.draft?.kind === "region" ) {
      this.draft.pts.pop();
      this.view.draft = { ...this.draft };
      this.view.dirty = true;
    }
    else if ( (key === "Delete" || key === "Backspace") && this.editing && this.selected ) this.deleteObject(this.selectedObject());
    else if ( !ctrl && !ev.altKey && key.length === 1 ) {
      const k = key.toUpperCase();
      const tool = Object.entries(TOOLS).find(([, t]) => t.key === k)?.[0];
      if ( tool ) this.setTool(tool);
      else if ( k === "F" ) this.view.fit();
      else handled = false;
    }
    else handled = false;
    if ( handled ) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  async onDrop(ev, onStage) {
    if ( !this.editing ) return;
    let data = null;
    try {
      data = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev);
    } catch ( err ) {
      try {
        data = JSON.parse(ev.dataTransfer?.getData("text/plain") || "null");
      } catch ( err2 ) {
        data = null;
      }
    }
    if ( !data?.uuid || !["JournalEntry", "JournalEntryPage"].includes(data.type) ) return;
    ev.preventDefault();
    let target = this.selectedObject();
    if ( onStage ) {
      const [cx, cy] = this.local(ev);
      target = this.view.hit(cx, cy) ?? null;
    }
    if ( !target ) return ui.notifications.warn(`${MODULE_TITLE}: solte o diário em cima de um objeto do mapa.`);
    this.pushHistory();
    target.journal = data.uuid;
    this.selected = target.id;
    this.touch({ panel: true });
    ui.notifications.info(`${MODULE_TITLE}: diário ligado a ${target.name || typeLabel(target)}.`);
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Dragging                                                                                         */
  /* ---------------------------------------------------------------------------------------------- */

  startDrag(o, world) {
    if ( o.type === "route" ) return;
    this.drag = {
      id: o.id, start: world, before: JSON.stringify(this.map), moved: false,
      ox: o.x, oy: o.y, pts: o.pts ? [...o.pts] : null, orbit: o.orbit ? { ...o.orbit } : null, R: o.R
    };
  }

  moveDrag(world, ev) {
    const d = this.drag;
    const o = this.obj(d.id);
    if ( !o || !this.down?.moved ) return;
    d.moved = true;
    const dx = world[0] - d.start[0];
    const dy = world[1] - d.start[1];
    const map = this.map;
    this.view.snap = null;
    if ( o.type === "region" ) {
      o.pts = d.pts.map((v, i) => Math.round((v + (i % 2 ? dy : dx)) * 100) / 100);
    }
    else if ( o.type === "belt" && o.p ) {
      const c = this.view.posOf(o.p);
      if ( c ) o.R = Math.max(1, Math.round(dist(world, c)));
    }
    else if ( ev.altKey && o.orbit ) {
      o.orbit = null;
      o.x = world[0];
      o.y = world[1];
    }
    else if ( ev.shiftKey && POINT_TYPES.has(o.type) ) {
      const center = this.nearestCenter(o, world, null);
      if ( center ) {
        const c = this.view.posOf(center.id);
        this.view.snap = { p: center.id, r: dist(world, c) };
      }
      if ( o.orbit ) {
        d.detached = d.detached ?? { ...o.orbit };
        o.orbit = null;
      }
      o.x = world[0];
      o.y = world[1];
    }
    else if ( o.orbit ) {
      const c = this.view.posOf(o.orbit.p);
      if ( c ) {
        const t = mapTime(map, now());
        o.orbit.r = Math.max(this.minOrbit(o, o.orbit.p), Math.round(dist(world, c) * 100) / 100);
        o.orbit.a = Math.round(normDeg(Math.atan2(world[1] - c[1], world[0] - c[0]) / DEG - o.orbit.s * t) * 100) / 100;
      }
    }
    else if ( d.ox !== undefined ) {
      o.x = Math.round((d.ox + dx) * 100) / 100;
      o.y = Math.round((d.oy + dy) * 100) / 100;
    }
    this.view.dirty = true;
    const t = performance.now();
    if ( t - this.lastEmit > 50 && o.type !== "region" ) {
      this.lastEmit = t;
      emitDrag(this.mapId, o.id, { x: o.x, y: o.y, orbit: o.orbit });
    }
  }

  endDrag() {
    const d = this.drag;
    this.drag = null;
    const o = this.obj(d.id);
    if ( !o || !d.moved ) {
      this.view.snap = null;
      return;
    }
    if ( this.view.snap ) {
      const pos = [o.x, o.y];
      this.attachOrbit(o, this.view.snap.p, pos);
    }
    this.view.snap = null;
    this.pushHistory(d.before);
    this.touch({ panel: true });
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Creating                                                                                         */
  /* ---------------------------------------------------------------------------------------------- */

  descendants(id) {
    const out = new Set([id]);
    let grew = true;
    while ( grew ) {
      grew = false;
      for ( const o of this.map.objects ) {
        if ( o.orbit && out.has(o.orbit.p) && !out.has(o.id) ) {
          out.add(o.id);
          grew = true;
        }
      }
    }
    return out;
  }

  /** Best orbit centre for a thing of `o.type` near `world`, within ~45% of the screen. */
  nearestCenter(o, world, types) {
    const prefer = types ?? PREFERRED_CENTER[o.type] ?? [...ORBIT_CENTERS];
    const blocked = o.id ? this.descendants(o.id) : new Set();
    const limit = (Math.hypot(this.view.cssW, this.view.cssH) * 0.45) / this.view.cam.zoom;
    let best = null;
    let bd = Infinity;
    for ( const c of this.map.objects ) {
      if ( !prefer.includes(c.type) || blocked.has(c.id) || c.id === o.id ) continue;
      if ( !this.editing && c.hidden ) continue;
      const p = this.view.posOf(c.id);
      if ( !p ) continue;
      const d = dist(p, world);
      if ( d < bd && d < limit ) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  defaultName(type, variant, r) {
    switch ( type ) {
      case "star": return systemName(r);
      case "planet": return word(r);
      case "moon": return word(r);
      case "gate": return gateName(r, word(r));
      case "station": return stationName(r, word(r));
      case "fleet": return `Frota ${word(r)}`;
      case "ship": return "Nave do grupo";
      case "nebula": return nebulaName(r);
      case "anomaly": return anomalyName(r);
      case "belt": return `Cinturão ${word(r)}`;
      case "field": return `Campo ${word(r)}`;
      case "comet": return `Cometa ${word(r)}`;
      case "beacon": return `Retransmissor ${word(r)}`;
      case "wreck": return `Destroços do ${word(r)}`;
      case "blackhole": return `${word(r)} X-${Math.floor(1 + r() * 9)}`;
      case "neutron": return `PSR ${Math.floor(1000 + r() * 8999)}`;
      default: return "";
    }
  }

  placeObject(world, ev) {
    const map = this.map;
    const [type, variant] = String(this.prefs.place || "planet:terrestre").split(":");
    if ( !TYPES[type] ) return;
    const r = rng(randomSeed());
    const raw = { type, variant, x: world[0], y: world[1], name: this.defaultName(type, variant, r), hidden: !!this.prefs.newHidden, seed: randomSeed() };
    if ( type === "nebula" ) raw.r = Math.round(160 / this.view.cam.zoom);
    if ( type === "field" ) raw.r = Math.round(50 / this.view.cam.zoom);
    if ( type === "label" ) raw.size = Math.round(22 / this.view.cam.zoom);
    if ( type === "planet" && ["gasoso", "gelado"].includes(variant) && r() < 0.5 ) Object.assign(raw, { rings: true, ringIn: 1.45, ringOut: 2.3, ringIncl: Math.round(16 + r() * 16) });
    const o = normalizeObject(raw);
    if ( !o ) return;
    this.pushHistory();
    map.objects.push(o);
    this.view.setMap(map, { showHidden: this.editing });
    if ( this.prefs.autoOrbit && type !== "nebula" && type !== "label" ) {
      const center = this.nearestCenter({ ...o, id: null }, world, null);
      if ( center ) {
        if ( type === "belt" ) {
          const c = this.view.posOf(center.id);
          o.p = center.id;
          o.R = Math.max(2, Math.round(dist(world, c)));
          o.w = Math.max(2, Math.round(o.R * 0.15));
          o.s = orbitSpeed(o.R) * 0.6;
        }
        else if ( !["star", "neutron", "blackhole"].includes(type) || ev?.shiftKey ) this.attachOrbit(o, center.id, world);
      }
    }
    this.selected = o.id;
    if ( !ev?.shiftKey ) {
      this.ed.tool = "select";
      this.ed.tab = "obj";
    }
    this.touch({ panel: true });
  }

  regionClick(world, cx, cy) {
    if ( !this.draft || this.draft.kind !== "region" ) this.draft = { kind: "region", pts: [] };
    const pts = this.draft.pts;
    if ( pts.length >= 3 ) {
      const [fx, fy] = this.view.toScreen(pts[0][0], pts[0][1]);
      if ( Math.hypot(fx / this.view.k - cx, fy / this.view.k - cy) < 10 ) return this.finishRegion();
    }
    pts.push(world);
    this.view.draft = { ...this.draft, cursor: world };
    this.view.dirty = true;
  }

  finishRegion() {
    const d = this.draft;
    this.draft = null;
    this.view.draft = null;
    if ( !d || d.pts.length < 3 ) return;
    const o = normalizeObject({ type: "region", name: "Região", pts: d.pts.flat(), hidden: !!this.prefs.newHidden });
    if ( !o ) return;
    this.pushHistory();
    this.map.objects.push(o);
    this.selected = o.id;
    this.ed.tool = "select";
    this.ed.tab = "obj";
    this.touch({ panel: true });
  }

  routeClick(world, hit, ev) {
    const point = hit && POINT_TYPES.has(hit.type) ? { id: hit.id, p: this.view.posOf(hit.id) ?? world } : { id: "", p: world };
    if ( !this.draft || this.draft.kind !== "route" ) {
      this.draft = { kind: "route", pts: [point.p], a: point.id, label: "destino…" };
      this.view.draft = { ...this.draft, cursor: world };
      this.view.dirty = true;
      return;
    }
    const a = this.draft;
    const objA = this.obj(a.a);
    const style = objA?.type === "gate" && hit?.type === "gate" ? "blink" : "nearlight";
    const o = normalizeObject({ type: "route", a: a.a, b: point.id, pts: [...a.pts[0], ...point.p], style, hidden: !!this.prefs.newHidden });
    this.pushHistory();
    this.map.objects.push(o);
    this.selected = o.id;
    if ( ev?.shiftKey ) {
      this.draft = { kind: "route", pts: [point.p], a: point.id, label: "destino…" };
      this.view.draft = { ...this.draft, cursor: world };
    }
    else {
      this.draft = null;
      this.view.draft = null;
      this.ed.tool = "select";
      this.ed.tab = "obj";
    }
    this.touch({ panel: true });
  }

  createLabel(world) {
    const o = normalizeObject({ type: "label", name: "Texto", x: world[0], y: world[1], size: Math.max(1, Math.round(22 / this.view.cam.zoom)), hidden: !!this.prefs.newHidden });
    this.pushHistory();
    this.map.objects.push(o);
    this.selected = o.id;
    this.ed.tool = "select";
    this.ed.tab = "obj";
    this.touch({ panel: true });
    requestAnimationFrame(() => {
      const input = this.shell.querySelector("[data-path=name]");
      input?.focus();
      input?.select();
    });
  }

  generateAt(world) {
    const g = this.prefs.gen;
    const sys = generateSystem(randomSeed(), {
      cx: world[0], cy: world[1], variant: g.variant || undefined,
      planets: [clamp(Math.min(g.pmin, g.pmax), 0, 14), clamp(Math.max(g.pmin, g.pmax), 0, 14)],
      gate: g.gate ? undefined : false, stations: g.stations ? undefined : 0
    });
    const objs = sys.objects.map(normalizeObject).filter(Boolean);
    this.pushHistory();
    this.map.objects.push(...objs);
    if ( this.prefs.newHidden ) objs.forEach(o => (o.hidden = true));
    this.selected = objs[0]?.id ?? null;
    this.ed.tool = "select";
    this.ed.tab = "obj";
    this.touch({ panel: true });
    const z = Math.min(this.view.cssW, this.view.cssH) / (sys.radius * 2.2);
    this.view.flyTo({ x: world[0], y: world[1], zoom: z });
  }

  duplicate(o) {
    const copy = normalizeObject({ ...structuredClone(o), id: uid(), name: o.name ? `${o.name} (cópia)` : "" });
    const off = 24 / this.view.cam.zoom;
    if ( copy.orbit ) copy.orbit.a = normDeg(copy.orbit.a + 25);
    else if ( copy.pts && copy.type === "region" ) copy.pts = copy.pts.map(v => v + off);
    else if ( Number.isFinite(copy.x) ) {
      copy.x += off;
      copy.y += off;
    }
    if ( copy.travel ) copy.travel = null;
    this.pushHistory();
    this.map.objects.push(copy);
    this.selected = copy.id;
    this.touch({ panel: true });
  }

  deleteObject(o) {
    if ( !o ) return;
    const map = this.map;
    this.pushHistory();
    // Children keep their place; routes keep a free end; belts lose their centre.
    for ( const x of map.objects ) {
      if ( x.orbit?.p === o.id ) {
        const p = this.view.posOf(x.id);
        x.orbit = null;
        if ( p ) [x.x, x.y] = p;
      }
      if ( x.type === "belt" && x.p === o.id ) {
        const p = this.view.posOf(o.id);
        x.p = "";
        if ( p ) [x.x, x.y] = p;
      }
      if ( x.type === "route" ) {
        const p = this.view.posOf(o.id);
        if ( x.a === o.id ) {
          x.a = "";
          if ( p ) [x.pts[0], x.pts[1]] = p;
        }
        if ( x.b === o.id ) {
          x.b = "";
          if ( p ) [x.pts[2], x.pts[3]] = p;
        }
      }
    }
    map.objects = map.objects.filter(x => x.id !== o.id);
    this.selected = null;
    this.touch({ panel: true });
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Travel, ruler, signals                                                                           */
  /* ---------------------------------------------------------------------------------------------- */

  objectPos(o) {
    if ( !o ) return null;
    if ( o.type === "region" ) {
      let x = 0;
      let y = 0;
      for ( let i = 0; i < o.pts.length; i += 2 ) {
        x += o.pts[i];
        y += o.pts[i + 1];
      }
      return [x / (o.pts.length / 2), y / (o.pts.length / 2)];
    }
    if ( o.type === "route" ) {
      const a = this.view.routeEnd(o, "a", 0);
      const b = this.view.routeEnd(o, "b", 2);
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    }
    if ( o.type === "belt" && o.p ) return this.view.posOf(o.p);
    return this.view.posOf(o.id) ?? [o.x ?? 0, o.y ?? 0];
  }

  focusZoom(o) {
    const cur = this.view.cam.zoom;
    const map = this.map;
    let size = 0;
    if ( o.type === "belt" ) size = (o.R ?? 100) * 2.4;
    else if ( o.type === "nebula" || o.type === "field" ) size = o.r * 3;
    else if ( POINT_TYPES.has(o.type) ) {
      const kids = map.objects.filter(x => x.orbit?.p === o.id);
      const reach = kids.reduce((m, x) => Math.max(m, x.orbit.r), 0);
      size = Math.max(baseRadius(o) * map.style.bodyScale * 14, reach * 2.3);
    }
    if ( !size ) return cur;
    const z = Math.min(this.view.cssW, this.view.cssH) / size;
    return clamp(z, cur / 50, cur * 50);
  }

  flashObject(id) {
    const p = this.view?.posOf(id);
    if ( p ) this.view.ping(p[0], p[1], "#5fd8ff", "");
  }

  isBlinkLeg(a, b) {
    const map = this.map;
    if ( !map?.scale.blink || !a || !b ) return false;
    const gateNear = o => {
      if ( o.type === "gate" ) return true;
      if ( o.orbit ) {
        const p = this.obj(o.orbit.p);
        if ( p?.type === "gate" ) return true;
      }
      return false;
    };
    return gateNear(a) && gateNear(b);
  }

  snapPoint(world, hit) {
    if ( hit && POINT_TYPES.has(hit.type) ) {
      const p = this.view.posOf(hit.id);
      if ( p ) return { p: [...p], id: hit.id };
    }
    return { p: world, id: "" };
  }

  rulerLabel(r) {
    const map = this.map;
    const a = this.obj(r.aId);
    const b = this.obj(r.bId);
    const blink = this.isBlinkLeg(a, b);
    const m = measure(map, dist(r.a, r.b), { blink: false });
    const head = `${formatDistance(m)}${a && b && a !== b ? `  ·  ${a.name || typeLabel(a)} → ${b.name || typeLabel(b)}` : ""}`;
    if ( blink ) return `${head}\nBlink entre portões: instantâneo\nSem blink: ${formatYears(m.years)} real · ${formatYears(m.subj)} subjetivo`;
    const lines = [head, `Tempo real a ${fmt(m.v, 4)}c: ${formatYears(m.years)}`];
    if ( m.gamma > 1.0005 ) lines.push(`Subjetivo (a bordo): ${formatYears(m.subj)} · γ ${fmt(m.gamma, 2)}`);
    return lines.join("\n");
  }

  distanceFromShip(o) {
    const map = this.map;
    if ( !o || !map || !this.view ) return "";
    const ship = map.objects.find(x => x.type === "ship" && (this.editing || !x.hidden));
    if ( !ship || ship.id === o.id ) return "";
    const a = this.view.posOf(ship.id);
    const b = this.objectPos(o);
    if ( !a || !b ) return "";
    const blink = this.isBlinkLeg(ship, o);
    return distanceLine(`Da ${ship.name || "nave"}`, describe(measure(map, dist(a, b), { blink })));
  }

  doPing(world) {
    if ( !this.map ) return;
    if ( !this.gm && !setting("pingJogadores", true) ) return ui.notifications.warn(`${MODULE_TITLE}: o mestre desligou os sinais dos jogadores.`);
    this.view.ping(world[0], world[1], userColor(game.user), game.user.name);
    emitPing(this.mapId, world[0], world[1]);
  }

  async travelTo(world, hit) {
    const map = this.map;
    const ship = this.selectedObject();
    if ( !ship || !["ship", "fleet"].includes(ship.type) ) return this.setTool("select");
    const nowMs = now();
    const from = this.view.posOf(ship.id) ?? [ship.x, ship.y];
    const dest = hit && hit.id !== ship.id && POINT_TYPES.has(hit.type) && !this.descendants(ship.id).has(hit.id) ? hit : null;
    const pxDist = dist(from, dest ? this.view.posOf(dest.id) ?? world : world) * this.view.cam.zoom;
    const dur = clamp(1.6 + Math.log2(1 + pxDist / 60) * 1.15, 1.6, 9);
    const tArr = mapTime(map, nowMs + dur * 1000);
    let to = world;
    let orbit = null;
    if ( dest ) {
      const dp = this.view.futurePos(dest.id, tArr, nowMs + dur * 1000) ?? this.view.posOf(dest.id) ?? world;
      const scale = map.style.bodyScale;
      const r = Math.max(baseRadius(dest) * scale * 1.9 + baseRadius(ship) * scale * 2.2, 6 / this.view.cam.zoom);
      const ang = Math.atan2(from[1] - dp[1], from[0] - dp[0]);
      to = [dp[0] + Math.cos(ang) * r, dp[1] + Math.sin(ang) * r];
      const s = orbitSpeed(r, SPEED_K[ship.type] ?? 1200) * 0.4;
      orbit = { p: dest.id, r: Math.round(r * 100) / 100, a: Math.round(normDeg(ang / DEG - s * tArr) * 100) / 100, s };
    }
    const origin = ship.orbit ? this.obj(ship.orbit.p) : null;
    this.pushHistory();
    if ( ship.trail ) {
      ship.path = [...(ship.path ?? []), Math.round(from[0] * 100) / 100, Math.round(from[1] * 100) / 100].slice(-400);
    }
    ship.travel = { x0: from[0], y0: from[1], x1: to[0], y1: to[1], start: nowMs, dur, to: dest?.id ?? "", orbit };
    ship.orbit = orbit;
    ship.x = Math.round(to[0] * 100) / 100;
    ship.y = Math.round(to[1] * 100) / 100;
    this.view.travelPreview = null;
    this.ed.tool = "select";
    this.touch({ panel: true });
    if ( this.prefs.announce ) {
      const blink = this.isBlinkLeg(origin ?? ship, dest);
      const m = measure(map, dist(from, to), { blink });
      const fromName = origin ? (origin.name || typeLabel(origin)) : "espaço aberto";
      const toName = dest ? (dest.name || typeLabel(dest)) : "um ponto no vazio";
      const content = `<div class="lsm-chat"><h3><i class="fa-solid fa-shuttle-space"></i> ${escapeHTML(ship.name || typeLabel(ship))}</h3><p>${escapeHTML(fromName)} → <b>${escapeHTML(toName)}</b></p><p>${escapeHTML(describe(m))}</p></div>`;
      try {
        await ChatMessage.implementation.create({ content, speaker: { alias: MODULE_TITLE } });
      } catch ( err ) {
        reportError(err, "chat");
      }
    }
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Maps: linking, atlas, files                                                                      */
  /* ---------------------------------------------------------------------------------------------- */

  systemMap(star) {
    const map = this.map;
    if ( star.link && this.atlas.maps[star.link] ) return this.switchMap(star.link);
    const sys = systemMapFor(star, { theme: map.style.theme });
    this.pushHistory();
    const m = this.addMap({ ...sys, parent: map.id, factions: map.factions, players: map.players }, { switchTo: false, save: false });
    star.link = m.id;
    this.touch();
    this.switchMap(m.id);
    ui.notifications.info(`${MODULE_TITLE}: mapa "${m.name}" criado e ligado à estrela.`);
  }

  openLink(o) {
    const target = this.atlas.maps[o.link];
    if ( !target ) return ui.notifications.warn(`${MODULE_TITLE}: o mapa ligado não existe mais.`);
    if ( !this.canSee(target) ) return ui.notifications.warn(`${MODULE_TITLE}: o mestre ainda não abriu esse mapa.`);
    this.switchMap(target.id);
  }

  showToPlayers(id) {
    const m = this.atlas.maps[id];
    if ( !m ) return;
    this.atlas.shown = id;
    this.save();
    flushAtlas().then(() => emitOpen(id));
    ui.notifications.info(`${MODULE_TITLE}: "${m.name}" mostrado aos jogadores.`);
    this.renderAll();
  }

  duplicateMap(id) {
    const src = this.atlas.maps[id];
    if ( !src ) return;
    const copy = structuredClone(src);
    delete copy.id;
    copy.name = `${src.name} (cópia)`;
    this.addMap(copy);
  }

  async deleteMap(id) {
    const m = this.atlas.maps[id];
    if ( !m ) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: `${MODULE_TITLE}: apagar mapa` },
      content: `<p>Apagar <b>${escapeHTML(m.name)}</b> (${m.objects.length} objetos)? Não dá para desfazer.</p>`,
      rejectClose: false
    });
    if ( !ok ) return;
    delete this.atlas.maps[id];
    this.atlas.order = this.atlas.order.filter(x => x !== id);
    if ( this.atlas.shown === id ) this.atlas.shown = "";
    for ( const other of Object.values(this.atlas.maps) ) {
      if ( other.parent === id ) other.parent = "";
      for ( const o of other.objects ) if ( o.link === id ) o.link = "";
    }
    this.save();
    if ( this.mapId === id ) this.switchMap(this.atlas.order[0] ?? null);
    else this.renderAll();
  }

  newSystemMap() {
    const g = this.prefs.gen;
    const sys = generateSystem(randomSeed(), {
      variant: g.variant || undefined,
      planets: [clamp(Math.min(g.pmin, g.pmax), 0, 14), clamp(Math.max(g.pmin, g.pmax), 0, 14)],
      gate: g.gate ? undefined : false, stations: g.stations ? undefined : 0
    });
    this.addMap({
      name: `Sistema ${sys.name}`, kind: "sistema", objects: sys.objects,
      style: { theme: "abismo", nebula: 0.55, stars: 1, orbits: true, hud: true, bodyScale: 1.5, seed: randomSeed() },
      scale: { unit: "ua", per: 60, speed: 0.995, blink: true },
      view: { x: 0, y: 0, zoom: Math.min(2, 560 / sys.radius) }
    });
  }

  newSectorMap() {
    const sector = generateSector(randomSeed(), { count: this.prefs.gen.count, factions: this.map?.factions ?? DEFAULT_FACTIONS });
    const m = this.addMap(sector);
    ui.notifications.info(`${MODULE_TITLE}: "${m.name}" gerado com ${m.objects.filter(o => o.type === "star").length} sistemas.`);
  }

  download(name, data) {
    foundry.utils.saveDataToFile(JSON.stringify(data, null, 1), "application/json", name);
  }

  importFile(kind) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = kind === "stargazer" ? ".json,.geojson,.topojson,application/json" : ".json,application/json";
    input.addEventListener("change", guard(async () => {
      const file = input.files?.[0];
      if ( !file ) return;
      const text = await foundry.utils.readTextFromFile(file);
      let data;
      try {
        data = JSON.parse(text);
      } catch ( err ) {
        throw new Error("o arquivo não é um JSON válido");
      }
      if ( kind === "stargazer" ) {
        const { map, report } = importStargazer(data, { name: file.name.replace(/\.(geo|topo)?json$/i, "") || "Importado do Stargazer" });
        const m = this.addMap(map);
        ui.notifications.info(`${MODULE_TITLE}: "${m.name}" importado: ${report.points} corpos/pontos, ${report.regions} regiões, ${report.routes} rotas, ${report.labels} textos, ${report.systems} sistemas agrupados.`);
        return;
      }
      if ( data?.atlas?.maps ) {
        const ids = Object.keys(data.atlas.maps);
        const remap = new Map(ids.map(id => [id, this.atlas.maps[id] ? uid("m") : id]));
        for ( const id of data.atlas.order ?? ids ) {
          const src = data.atlas.maps[id];
          if ( !src ) continue;
          const nid = remap.get(id);
          const map = normalizeMap({ ...src, id: nid, parent: remap.get(src.parent) ?? "" }, nid);
          for ( const o of map.objects ) if ( o.link ) o.link = remap.get(o.link) ?? "";
          this.atlas.maps[nid] = map;
          this.atlas.order.push(nid);
        }
        this.save();
        this.renderAll();
        return ui.notifications.info(`${MODULE_TITLE}: ${ids.length} mapa(s) importado(s).`);
      }
      const src = data?.map ?? (Array.isArray(data?.objects) ? data : null);
      if ( !src ) throw new Error("não reconheci o arquivo (esperava um mapa ou atlas deste módulo)");
      const copy = { ...src };
      delete copy.id;
      copy.parent = "";
      this.addMap(copy);
    }, "importar"));
    input.click();
  }

  async openJournal(uuid) {
    if ( !uuid ) return;
    const doc = await fromUuid(uuid);
    if ( !doc ) return ui.notifications.warn(`${MODULE_TITLE}: diário não encontrado.`);
    const entry = doc.documentName === "JournalEntryPage" ? doc.parent : doc;
    if ( !entry?.testUserPermission?.(game.user, "LIMITED") ) return ui.notifications.warn(`${MODULE_TITLE}: você não tem permissão para ver esse diário.`);
    if ( doc.documentName === "JournalEntryPage" ) entry.sheet.render({ force: true, pageId: doc.id });
    else entry.sheet.render({ force: true });
  }

  pickImage() {
    const map = this.map;
    if ( !map ) return;
    const FP = foundry.applications.apps.FilePicker.implementation;
    const fp = new FP({
      type: "image", current: map.style.image,
      callback: path => {
        this.pushHistory();
        map.style.image = path;
        this.touch({ panel: true });
      }
    });
    fp.render({ force: true });
  }

  exportPNG() {
    if ( !this.view || !this.map ) return;
    const c = this.view.snapshot();
    c.toBlob(blob => {
      if ( !blob ) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${slug(this.map.name)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, "image/png");
  }

  toggleFull() {
    if ( this.fullPrev ) {
      this.setPosition(this.fullPrev);
      this.fullPrev = null;
      this.element?.classList.remove("lsm-full");
    }
    else {
      const p = this.position;
      this.fullPrev = { left: p.left, top: p.top, width: p.width, height: p.height };
      this.setPosition({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
      this.element?.classList.add("lsm-full");
    }
  }
}
