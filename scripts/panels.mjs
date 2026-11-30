/**
 * Lancer Stelar Map: HTML of the side panel (inspector, palette, map settings, atlas, places, details).
 * Pure string builders; app.mjs binds the events by delegation.
 */
import { escapeHTML as e, fmt, mix } from "./constants.mjs";
import {
  CATEGORIES, COMMON_FIELDS, GRIDS, ORBIT_CENTERS, POINT_TYPES, STAR_VARIANTS, THEMES, TYPES, UNITS,
  baseRadius, paletteEntries, variantOf
} from "./catalog.mjs";
import { MAP_KINDS } from "./store.mjs";
import { SPEEDS } from "./travel.mjs";

export const TOOLS = {
  select: { label: "Selecionar e mover", icon: "fa-solid fa-arrow-pointer", key: "V", gm: false },
  add: { label: "Adicionar objeto", icon: "fa-solid fa-plus", key: "A", gm: true },
  region: { label: "Desenhar região", icon: "fa-solid fa-draw-polygon", key: "R", gm: true },
  route: { label: "Traçar rota", icon: "fa-solid fa-route", key: "T", gm: true },
  label: { label: "Texto no mapa", icon: "fa-solid fa-font", key: "L", gm: true },
  gen: { label: "Gerar sistema estelar no clique", icon: "fa-solid fa-wand-magic-sparkles", key: "G", gm: true },
  travel: { label: "Viajar com a nave selecionada", icon: "fa-solid fa-shuttle-space", key: "N", gm: true },
  ruler: { label: "Régua de viagem (distância e tempo)", icon: "fa-solid fa-ruler", key: "M", gm: false },
  ping: { label: "Fazer um sinal para todos", icon: "fa-solid fa-bullseye", key: "P", gm: false }
};

export const HINTS = {
  select: "Clique para selecionar. Arraste para mover (Shift: prender na órbita do corpo mais próximo · Alt: soltar da órbita). Arraste o vazio ou use o botão direito para andar; roda do mouse para o zoom.",
  selectPlayer: "Clique em algo para ver os detalhes. Arraste para andar; roda do mouse para o zoom. Duplo clique: sinal para todos.",
  add: "Clique no mapa para pôr o objeto escolhido na aba Adicionar. Esc volta para a seleção.",
  region: "Clique para pôr os pontos da região. Duplo clique, Enter ou clique no primeiro ponto fecha. Backspace apaga o último ponto.",
  route: "Clique na origem e depois no destino (objetos ou pontos vazios). Shift mantém a ferramenta para a próxima rota.",
  label: "Clique onde vai o texto.",
  gen: "Clique onde vai o centro do novo sistema (opções na aba Adicionar).",
  travel: "Clique no destino da nave selecionada (um objeto para entrar em órbita, ou um ponto vazio).",
  ruler: "Arraste para medir. As pontas grudam nos objetos. Entre dois portões de blink, a viagem é instantânea.",
  ping: "Clique para fazer um sinal que todos veem."
};

const opt = (value, label, selected) => `<option value="${e(value)}"${selected ? " selected" : ""}>${e(label)}</option>`;
const icon = cls => `<i class="${cls}"></i>`;

export function typeLabel(o) {
  const def = TYPES[o.type];
  if ( !def ) return o.type;
  const v = def.variants?.[o.variant];
  return v ? v.label : def.label;
}

export function swatch(o) {
  const v = variantOf(o);
  const c = o.color ?? v?.c1 ?? TYPES[o.type]?.fields.find(f => f.key === "color")?.def ?? "#8fb4d8";
  return c;
}

/** Value shown for a nullable field (what the map uses when the field is empty). */
export function effective(o, key) {
  const v = variantOf(o) ?? {};
  switch ( key ) {
    case "r": return baseRadius(o);
    case "color": return v.c1 ?? null;
    case "color2": return v.c2 ?? null;
    case "color3": return v.c3 ?? null;
    case "atmo": return v.atmo ?? v.c1 ?? null;
    case "atmoStr": return v.atmoStr ?? 0.5;
    case "clouds": return v.clouds ?? 0;
    case "emit": return v.emit ?? 0;
    case "glow": return v.glow ?? 1;
    case "ringColor": return mix(o.color ?? v.c1 ?? "#888888", "#d8c8a8", 0.55);
    default: return null;
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Inspector                                                                                        */
/* ---------------------------------------------------------------------------------------------- */

function numField(f, o, value) {
  const eff = value ?? effective(o, f.key) ?? f.def ?? f.min ?? 0;
  const max = f.key === "R" || f.key === "w" || f.key === "r" ? Math.max(f.max > 5000 ? 2000 : f.max, Math.ceil(eff * 2.5)) : f.max;
  const reset = f.def === null && value !== null ? `<button type="button" class="lsm-mini" data-act="reset" data-path="${f.key}" data-tooltip="Voltar ao padrão do tipo">${icon("fa-solid fa-rotate-left")}</button>` : "";
  return `<label class="lsm-f lsm-num"><span>${e(f.label)}</span>
    <input type="range" data-path="${f.key}" data-kind="num" min="${f.min}" max="${Math.min(max, f.max)}" step="${f.step}" value="${eff}">
    <input type="number" data-path="${f.key}" data-kind="num" min="${f.min}" max="${f.max}" step="${f.step}" value="${Math.round(eff * 1000) / 1000}">${reset}</label>`;
}

function fieldHTML(f, o, ctx) {
  const value = o[f.key];
  switch ( f.kind ) {
    case "str":
      return `<label class="lsm-f"><span>${e(f.label)}</span><input type="text" data-path="${f.key}" data-kind="str" value="${e(value)}" maxlength="${f.max ?? 200}"></label>`;
    case "text":
      return `<label class="lsm-f lsm-col"><span>${e(f.label)}</span><textarea data-path="${f.key}" data-kind="text" rows="${f.key === "gm" ? 3 : 4}">${e(value)}</textarea></label>`;
    case "num":
      return numField(f, o, value);
    case "bool":
      return `<label class="lsm-f lsm-check"><input type="checkbox" data-path="${f.key}" data-kind="bool"${value ? " checked" : ""}><span>${e(f.label)}</span></label>`;
    case "color": {
      const eff = value ?? effective(o, f.key) ?? "#888888";
      const reset = value !== null && f.def === null ? `<button type="button" class="lsm-mini" data-act="reset" data-path="${f.key}" data-tooltip="Voltar à cor do tipo">${icon("fa-solid fa-rotate-left")}</button>` : "";
      return `<label class="lsm-f lsm-color"><span>${e(f.label)}</span><input type="color" data-path="${f.key}" data-kind="color" value="${e(eff)}">${reset}</label>`;
    }
    case "pick": {
      const opts = Object.entries(f.table).map(([k, v]) => opt(k, typeof v === "string" ? v : v.label, k === value)).join("");
      return `<label class="lsm-f"><span>${e(f.label)}</span><select data-path="${f.key}" data-kind="pick">${opts}</select></label>`;
    }
    case "faction": {
      const opts = [opt("", "(nenhuma)", !value), ...ctx.map.factions.map(fa => opt(fa.id, fa.name, fa.id === value))].join("");
      return `<label class="lsm-f"><span>${e(f.label)}</span><select data-path="${f.key}" data-kind="faction">${opts}</select></label>`;
    }
    case "ref": {
      const pool = ctx.map.objects.filter(x => x.id !== o.id && (f.filter === "center" ? ORBIT_CENTERS.has(x.type) : POINT_TYPES.has(x.type)));
      const opts = [opt("", "(nenhum)", !value), ...pool.map(x => opt(x.id, `${x.name || typeLabel(x)} · ${typeLabel(x)}`, x.id === value))].join("");
      return `<label class="lsm-f"><span>${e(f.label)}</span><select data-path="${f.key}" data-kind="ref">${opts}</select></label>`;
    }
    case "map": {
      const maps = ctx.atlas.order.map(id => ctx.atlas.maps[id]).filter(m => m && m.id !== ctx.map.id);
      const opts = [opt("", "(nenhum)", !value), ...maps.map(m => opt(m.id, m.name, m.id === value))].join("");
      return `<label class="lsm-f"><span>${e(f.label)}</span><select data-path="${f.key}" data-kind="map">${opts}</select></label>`;
    }
    case "journal": {
      const name = value ? (ctx.journalName?.(value) ?? value) : "";
      return `<div class="lsm-f lsm-journal" data-drop="journal"><span>${e(f.label)}</span>
        ${value ? `<a class="lsm-link" data-act="open-journal" data-uuid="${e(value)}">${icon("fa-solid fa-book-open")} ${e(name)}</a>
        <button type="button" class="lsm-mini" data-act="reset" data-path="journal" data-tooltip="Desligar">${icon("fa-solid fa-link-slash")}</button>`
        : `<em>Arraste um diário (ou página) para cá</em>`}</div>`;
    }
    case "seed":
      return `<label class="lsm-f lsm-num"><span>${e(f.label)}</span><input type="number" data-path="seed" data-kind="num" min="1" step="1" value="${value}"><button type="button" class="lsm-mini" data-act="reroll" data-tooltip="Outra aparência">${icon("fa-solid fa-dice")}</button></label>`;
    case "orbit":
      return orbitHTML(o, ctx);
    default:
      return "";
  }
}

function descendants(map, id) {
  const out = new Set([id]);
  let grew = true;
  while ( grew ) {
    grew = false;
    for ( const o of map.objects ) {
      if ( o.orbit && out.has(o.orbit.p) && !out.has(o.id) ) {
        out.add(o.id);
        grew = true;
      }
    }
  }
  return out;
}

function orbitHTML(o, ctx) {
  const blocked = descendants(ctx.map, o.id);
  const pool = ctx.map.objects.filter(x => ORBIT_CENTERS.has(x.type) && !blocked.has(x.id));
  const orb = o.orbit;
  const opts = [opt("", "(sem órbita: posição livre)", !orb), ...pool.map(x => opt(x.id, `${x.name || typeLabel(x)} · ${typeLabel(x)}`, orb?.p === x.id))].join("");
  let body = `<label class="lsm-f"><span>Orbita em volta de</span><select data-orbit="p">${opts}</select></label>`;
  if ( orb ) {
    const rmax = Math.max(200, Math.ceil(orb.r * 2.5));
    body += `<label class="lsm-f lsm-num"><span>Raio da órbita</span><input type="range" data-orbit="r" min="0" max="${rmax}" step="0.5" value="${orb.r}"><input type="number" data-orbit="r" min="0" step="0.5" value="${orb.r}"></label>
      <label class="lsm-f lsm-num"><span>Ângulo inicial (°)</span><input type="range" data-orbit="a" min="0" max="360" step="1" value="${orb.a}"><input type="number" data-orbit="a" min="0" max="360" step="1" value="${orb.a}"></label>
      <label class="lsm-f lsm-num"><span>Velocidade (°/s)</span><input type="range" data-orbit="s" min="-20" max="20" step="0.01" value="${orb.s}"><input type="number" data-orbit="s" step="0.01" value="${orb.s}"></label>
      <div class="lsm-row"><button type="button" data-act="kepler">${icon("fa-solid fa-gauge")} Velocidade natural</button><button type="button" data-act="reverse">${icon("fa-solid fa-arrows-rotate")} Inverter sentido</button></div>`;
  }
  return `<div class="lsm-orbit">${body}</div>`;
}

export function inspector(o, ctx) {
  if ( !o ) {
    return `<div class="lsm-empty">${icon("fa-solid fa-hand-pointer")}<p>Clique em algo no mapa para editar.</p><p class="lsm-dim">Ou escolha um objeto na aba <b>Adicionar</b>.</p></div>`;
  }
  const def = TYPES[o.type];
  const fields = [...COMMON_FIELDS, ...def.fields];
  const groups = new Map();
  for ( const f of fields ) {
    if ( f.key === "unknown" && !POINT_TYPES.has(o.type) ) continue;
    if ( f.key.startsWith("ring") && !o.rings && f.key !== "rings" ) continue;
    const g = f.group ?? "Geral";
    if ( !groups.has(g) ) groups.set(g, []);
    groups.get(g).push(f);
  }
  const extra = [];
  if ( ["star", "neutron", "blackhole"].includes(o.type) ) extra.push(`<button type="button" data-act="system-map">${icon("fa-solid fa-diagram-project")} ${o.link ? "Abrir mapa do sistema" : "Criar mapa do sistema"}</button>`);
  else if ( o.link ) extra.push(`<button type="button" data-act="open-link">${icon("fa-solid fa-diagram-project")} Abrir mapa ligado</button>`);
  if ( o.type === "ship" || o.type === "fleet" ) {
    extra.push(`<button type="button" data-act="tool" data-tool="travel">${icon("fa-solid fa-shuttle-space")} Viajar…</button>`);
    if ( o.path?.length ) extra.push(`<button type="button" data-act="clear-trail">${icon("fa-solid fa-eraser")} Apagar rastro</button>`);
  }
  if ( o.type === "route" ) extra.push(`<button type="button" data-act="flip-route">${icon("fa-solid fa-right-left")} Inverter</button>`);
  const body = [...groups.entries()].map(([g, list]) => {
    const open = ctx.openGroups.has(g) || (g === "Geral" && !ctx.closedGroups.has(g));
    return `<details class="lsm-group" data-group="${e(g)}"${open ? " open" : ""}><summary>${e(g)}</summary>${list.map(f => fieldHTML(f, o, ctx)).join("")}</details>`;
  }).join("");
  return `<div class="lsm-insp" data-id="${e(o.id)}">
    <header class="lsm-insp-head"><span class="lsm-dot" style="--c:${e(swatch(o))}"></span><div><b>${e(o.name || typeLabel(o))}</b><small>${e(typeLabel(o))}</small></div></header>
    <div class="lsm-row lsm-actions">
      <button type="button" data-act="center" data-tooltip="Centralizar">${icon("fa-solid fa-crosshairs")}</button>
      <button type="button" data-act="spot" data-tooltip="Mostrar aos jogadores (leva a vista deles até aqui)">${icon("fa-solid fa-eye")}</button>
      <button type="button" data-act="duplicate" data-tooltip="Duplicar">${icon("fa-solid fa-clone")}</button>
      <button type="button" data-act="delete" class="lsm-danger" data-tooltip="Excluir (Delete)">${icon("fa-solid fa-trash")}</button>
    </div>
    ${extra.length ? `<div class="lsm-row lsm-wrap">${extra.join("")}</div>` : ""}
    ${body}
  </div>`;
}

/* ---------------------------------------------------------------------------------------------- */
/* Palette and generators                                                                           */
/* ---------------------------------------------------------------------------------------------- */

export function palette(ctx) {
  const entries = paletteEntries();
  const cats = Object.entries(CATEGORIES).map(([key, c]) => {
    const list = entries.filter(p => p.cat === key);
    if ( !list.length ) return "";
    const btns = list.map(p => {
      const sample = { type: p.type, variant: p.variant };
      const col = swatch(sample);
      return `<button type="button" class="lsm-pal${ctx.place === p.key ? " is-on" : ""}" data-act="place" data-key="${e(p.key)}" data-tooltip="${e(p.typeLabel)}"><span class="lsm-dot" style="--c:${e(col)}"></span>${icon(TYPES[p.type].icon)}<span>${e(p.label)}</span></button>`;
    }).join("");
    const open = !ctx.closedCats.has(key);
    return `<details class="lsm-group" data-cat="${key}"${open ? " open" : ""}><summary>${icon(c.icon)} ${e(c.label)}</summary><div class="lsm-pals">${btns}</div></details>`;
  }).join("");
  const g = ctx.gen;
  const starOpts = [opt("", "Aleatória", !g.variant), ...Object.entries(STAR_VARIANTS).map(([k, v]) => opt(k, v.label, g.variant === k))].join("");
  return `<div class="lsm-addpane">
    <div class="lsm-row lsm-wrap lsm-tools2">
      <button type="button" data-act="tool" data-tool="region">${icon("fa-solid fa-draw-polygon")} Região</button>
      <button type="button" data-act="tool" data-tool="route">${icon("fa-solid fa-route")} Rota</button>
      <button type="button" data-act="tool" data-tool="label">${icon("fa-solid fa-font")} Texto</button>
    </div>
    <label class="lsm-f lsm-check"><input type="checkbox" data-pref="autoOrbit"${ctx.prefs.autoOrbit ? " checked" : ""}><span>Pôr em órbita do corpo mais próximo</span></label>
    <label class="lsm-f lsm-check"><input type="checkbox" data-pref="newHidden"${ctx.prefs.newHidden ? " checked" : ""}><span>Criar oculto dos jogadores</span></label>
    ${cats}
    <details class="lsm-group" data-cat="gen" open><summary>${icon("fa-solid fa-wand-magic-sparkles")} Geradores</summary>
      <label class="lsm-f"><span>Estrela do sistema</span><select data-gen="variant">${starOpts}</select></label>
      <label class="lsm-f lsm-num"><span>Planetas: mínimo</span><input type="number" data-gen="pmin" min="0" max="14" value="${g.pmin}"></label>
      <label class="lsm-f lsm-num"><span>Planetas: máximo</span><input type="number" data-gen="pmax" min="0" max="14" value="${g.pmax}"></label>
      <label class="lsm-f lsm-check"><input type="checkbox" data-gen="gate"${g.gate ? " checked" : ""}><span>Com portão de blink</span></label>
      <label class="lsm-f lsm-check"><input type="checkbox" data-gen="stations"${g.stations ? " checked" : ""}><span>Com estações</span></label>
      <div class="lsm-row lsm-wrap">
        <button type="button" data-act="tool" data-tool="gen">${icon("fa-solid fa-sun")} Sistema no clique</button>
        <button type="button" data-act="gen-field">${icon("fa-solid fa-cookie")} Campo de asteroides no centro</button>
      </div>
      <hr>
      <label class="lsm-f lsm-num"><span>Sistemas no setor</span><input type="number" data-gen="count" min="3" max="80" value="${g.count}"></label>
      <div class="lsm-row lsm-wrap"><button type="button" data-act="gen-sector">${icon("fa-solid fa-diagram-project")} Gerar setor (mapa novo)</button></div>
      <p class="lsm-dim">O setor sai com sistemas, territórios das facções, corredores de blink, rotas nearlight e nebulosas. Cada estrela abre o mapa detalhado do seu sistema (o mesmo sorteio, sempre).</p>
    </details>
  </div>`;
}

/* ---------------------------------------------------------------------------------------------- */
/* Map settings                                                                                     */
/* ---------------------------------------------------------------------------------------------- */

const mnum = (path, label, value, min, max, step) => `<label class="lsm-f lsm-num"><span>${e(label)}</span><input type="range" data-map="${path}" data-kind="num" min="${min}" max="${max}" step="${step}" value="${value}"><input type="number" data-map="${path}" data-kind="num" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
const mcheck = (path, label, value) => `<label class="lsm-f lsm-check"><input type="checkbox" data-map="${path}" data-kind="bool"${value ? " checked" : ""}><span>${e(label)}</span></label>`;
const mselect = (path, label, table, value) => `<label class="lsm-f"><span>${e(label)}</span><select data-map="${path}" data-kind="pick">${Object.entries(table).map(([k, v]) => opt(k, typeof v === "string" ? v : v.label, String(k) === String(value))).join("")}</select></label>`;

export function mapPanel(map, ctx) {
  const s = map.style;
  const sc = map.scale;
  const speedKey = Object.keys(SPEEDS).find(k => Math.abs(Number(k) - sc.speed) < 1e-9) ?? "custom";
  const speeds = { ...SPEEDS, custom: "Outra (digite abaixo)" };
  const factions = map.factions.map(f => `<div class="lsm-faction" data-fid="${e(f.id)}"><input type="color" data-faction="color" value="${e(f.color)}"><input type="text" data-faction="name" value="${e(f.name)}"><button type="button" class="lsm-mini" data-act="del-faction" data-tooltip="Remover">${icon("fa-solid fa-xmark")}</button></div>`).join("");
  return `<div class="lsm-mappane">
    <details class="lsm-group" open><summary>Mapa</summary>
      <label class="lsm-f"><span>Nome</span><input type="text" data-map="name" data-kind="str" value="${e(map.name)}"></label>
      ${mselect("kind", "Tipo", MAP_KINDS, map.kind)}
      ${mcheck("players", "Jogadores podem abrir este mapa pelo Atlas e pelos links", map.players)}
      <div class="lsm-row lsm-wrap"><button type="button" data-act="save-view">${icon("fa-solid fa-camera")} Vista atual = vista inicial</button></div>
    </details>
    <details class="lsm-group" open><summary>Tempo</summary>
      ${mnum("time.rate", "Velocidade das órbitas (×)", map.time.rate, 0, 20, 0.05)}
      ${mcheck("time.paused", "Tempo parado (órbitas congeladas)", map.time.paused)}
    </details>
    <details class="lsm-group"><summary>Visual</summary>
      ${mselect("style.theme", "Céu", THEMES, s.theme)}
      ${mnum("style.nebula", "Nebulosa de fundo", s.nebula, 0, 1.5, 0.05)}
      ${mnum("style.stars", "Estrelas de fundo", s.stars, 0, 2.5, 0.05)}
      <div class="lsm-row"><button type="button" data-act="reroll-sky">${icon("fa-solid fa-dice")} Outro céu</button></div>
      ${mselect("style.grid", "Grade", GRIDS, s.grid)}
      ${mnum("style.gridSize", "Tamanho da grade", s.gridSize, 5, 5000, 5)}
      ${mcheck("style.orbits", "Mostrar órbitas", s.orbits)}
      ${mnum("style.bodyScale", "Tamanho dos corpos (×)", s.bodyScale, 0.05, 10, 0.05)}
      ${mcheck("style.minPx", "Tamanho mínimo na tela (sempre visível)", s.minPx)}
      ${mnum("style.labels", "Tamanho dos nomes (×)", s.labels, 0.4, 3, 0.05)}
      ${mcheck("style.hud", "Moldura de console e barra de escala", s.hud)}
      ${mcheck("style.scan", "Linhas de varredura (holograma)", s.scan)}
    </details>
    <details class="lsm-group"><summary>Imagem de fundo</summary>
      <label class="lsm-f"><span>Arquivo</span><input type="text" data-map="style.image" data-kind="str" value="${e(s.image)}" placeholder="caminho da imagem"><button type="button" class="lsm-mini" data-act="pick-image" data-tooltip="Escolher">${icon("fa-solid fa-folder-open")}</button></label>
      ${mnum("style.imageW", "Largura (unidades do mapa)", s.imageW, 10, 50000, 10)}
      ${mnum("style.imageX", "Centro X", s.imageX, -50000, 50000, 1)}
      ${mnum("style.imageY", "Centro Y", s.imageY, -50000, 50000, 1)}
      ${mnum("style.imageOpacity", "Opacidade", s.imageOpacity, 0, 1, 0.05)}
    </details>
    <details class="lsm-group"><summary>Escala e viagem</summary>
      ${mselect("scale.unit", "Unidade", Object.fromEntries(Object.entries(UNITS).map(([k, u]) => [k, u.label])), sc.unit)}
      ${mnum("scale.per", `Unidades do mapa por ${UNITS[sc.unit]?.short ?? "al"}`, Math.round(sc.per * 1000) / 1000, 0.001, 5000, 0.001)}
      ${mselect("scale.speedPreset", "Velocidade das naves", speeds, speedKey)}
      <label class="lsm-f lsm-num"><span>Fração da luz (c)</span><input type="number" data-map="scale.speed" data-kind="num" min="0.0001" max="0.999999" step="0.0001" value="${sc.speed}"></label>
      ${mcheck("scale.blink", "Portão a portão = blink instantâneo", sc.blink)}
      <p class="lsm-dim">A régua mostra o tempo real (o que passa na galáxia) e o subjetivo (o que a tripulação vive), como na viagem nearlight de Lancer.</p>
    </details>
    <details class="lsm-group"><summary>Facções</summary>
      <div class="lsm-factions">${factions}</div>
      <div class="lsm-row lsm-wrap"><button type="button" data-act="add-faction">${icon("fa-solid fa-plus")} Facção</button><button type="button" data-act="reset-factions">${icon("fa-solid fa-rotate-left")} Facções de Lancer</button></div>
    </details>
    <details class="lsm-group"><summary>Exportar</summary>
      <div class="lsm-row lsm-wrap">
        <button type="button" data-act="export-map">${icon("fa-solid fa-file-export")} Este mapa (JSON)</button>
        <button type="button" data-act="export-png">${icon("fa-solid fa-image")} Imagem PNG</button>
      </div>
    </details>
  </div>`;
}

/* ---------------------------------------------------------------------------------------------- */
/* Atlas                                                                                            */
/* ---------------------------------------------------------------------------------------------- */

export function atlasPanel(atlas, ctx) {
  const rows = atlas.order.map(id => atlas.maps[id]).filter(Boolean).map(m => {
    const cur = m.id === ctx.mapId;
    const shown = m.id === atlas.shown;
    return `<div class="lsm-maprow${cur ? " is-cur" : ""}" data-mid="${e(m.id)}">
      <button type="button" class="lsm-mapname" data-act="open-map" data-mid="${e(m.id)}">${icon(m.kind === "sistema" ? "fa-solid fa-sun" : (m.kind === "setor" ? "fa-solid fa-diagram-project" : "fa-solid fa-map"))} <span>${e(m.name)}</span>
        <small>${m.objects.length} objetos${shown ? " · <b>mostrado</b>" : ""}${m.players ? " · aberto" : ""}</small></button>
      <button type="button" class="lsm-mini" data-act="show-map" data-mid="${e(m.id)}" data-tooltip="Mostrar aos jogadores">${icon(shown ? "fa-solid fa-tv" : "fa-solid fa-display")}</button>
      <button type="button" class="lsm-mini" data-act="dup-map" data-mid="${e(m.id)}" data-tooltip="Duplicar">${icon("fa-solid fa-clone")}</button>
      <button type="button" class="lsm-mini lsm-danger" data-act="del-map" data-mid="${e(m.id)}" data-tooltip="Apagar">${icon("fa-solid fa-trash")}</button>
    </div>`;
  }).join("");
  return `<div class="lsm-atlaspane">
    <div class="lsm-maplist">${rows || "<p class=\"lsm-dim\">Nenhum mapa ainda.</p>"}</div>
    <div class="lsm-row lsm-wrap">
      <button type="button" data-act="new-map">${icon("fa-solid fa-file")} Mapa vazio</button>
      <button type="button" data-act="new-system">${icon("fa-solid fa-sun")} Sistema gerado</button>
      <button type="button" data-act="gen-sector">${icon("fa-solid fa-diagram-project")} Setor gerado</button>
    </div>
    <details class="lsm-group" open><summary>Importar</summary>
      <div class="lsm-row lsm-wrap">
        <button type="button" data-act="import-stargazer">${icon("fa-solid fa-satellite-dish")} Do Stargazer (GeoJSON / TopoJSON)</button>
        <button type="button" data-act="import-json">${icon("fa-solid fa-file-import")} Mapa ou atlas (JSON deste módulo)</button>
      </div>
      <p class="lsm-dim">No Stargazer, abra o seu mapa, menu → Download → Geojson (ou Topojson). Os mapas que você cria lá ficam só no seu navegador, por isso o módulo importa o arquivo baixado.</p>
      <div class="lsm-row lsm-wrap"><button type="button" data-act="export-atlas">${icon("fa-solid fa-box-archive")} Backup do atlas inteiro</button></div>
    </details>
  </div>`;
}

/* ---------------------------------------------------------------------------------------------- */
/* Places (everybody) and details (players)                                                         */
/* ---------------------------------------------------------------------------------------------- */

export function placesPanel(map, ctx) {
  const q = ctx.query.trim().toLowerCase();
  const list = map.objects.filter(o => !["route"].includes(o.type) && (ctx.gm || !o.hidden));
  const items = list.map(o => {
    const unknown = !ctx.showHidden && o.unknown;
    const name = unknown ? "Sinal desconhecido" : (o.name || typeLabel(o));
    return { o, name, label: unknown ? "?" : typeLabel(o) };
  }).filter(i => !q || i.name.toLowerCase().includes(q) || i.label.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const rows = items.slice(0, 400).map(({ o, name, label }) => `<button type="button" class="lsm-place${ctx.selected === o.id ? " is-on" : ""}${o.hidden ? " is-hidden" : ""}" data-act="goto" data-id="${e(o.id)}"><span class="lsm-dot" style="--c:${e(swatch(o))}"></span><span>${e(name)}</span><small>${e(label)}</small>${o.link ? icon("fa-solid fa-diagram-project") : ""}${o.hidden ? icon("fa-solid fa-eye-slash") : ""}</button>`).join("");
  return `<div class="lsm-placespane">
    <input type="search" class="lsm-search" data-act="search" placeholder="Procurar…" value="${e(ctx.query)}">
    <div class="lsm-places">${rows || "<p class=\"lsm-dim\">Nada por aqui.</p>"}</div>
  </div>`;
}

export function detailsPanel(o, map, ctx) {
  if ( !o ) return `<div class="lsm-empty">${icon("fa-solid fa-satellite")}<p>Clique em algo no mapa para ver os detalhes.</p></div>`;
  const unknown = !ctx.showHidden && o.unknown;
  if ( unknown ) {
    return `<div class="lsm-details"><h3>Sinal desconhecido</h3><p class="lsm-dim">Os sensores captam algo aqui, mas não há leitura confiável.</p>${ctx.distance ?? ""}</div>`;
  }
  const faction = map.factions.find(f => f.id === o.faction);
  const linked = o.link ? ctx.atlas.maps[o.link] : null;
  const canOpenLink = linked && (ctx.gm || linked.players || ctx.atlas.shown === linked.id);
  const orbitOf = o.orbit ? map.objects.find(x => x.id === o.orbit.p) : null;
  return `<div class="lsm-details">
    <header class="lsm-insp-head"><span class="lsm-dot" style="--c:${e(swatch(o))}"></span><div><b>${e(o.name || typeLabel(o))}</b><small>${e(typeLabel(o))}</small></div></header>
    ${faction ? `<p><span class="lsm-tag" style="--c:${e(faction.color)}">${e(faction.name)}</span></p>` : ""}
    ${orbitOf && !(orbitOf.hidden && !ctx.gm) ? `<p class="lsm-dim">Em órbita de ${e(orbitOf.unknown && !ctx.showHidden ? "sinal desconhecido" : (orbitOf.name || typeLabel(orbitOf)))}</p>` : ""}
    ${o.desc ? `<div class="lsm-desc">${e(o.desc).replace(/\n/g, "<br>")}</div>` : ""}
    ${ctx.distance ?? ""}
    <div class="lsm-row lsm-wrap">
      <button type="button" data-act="center">${icon("fa-solid fa-crosshairs")} Centralizar</button>
      ${canOpenLink ? `<button type="button" data-act="open-link">${icon("fa-solid fa-diagram-project")} Abrir ${e(linked.name)}</button>` : ""}
      ${o.journal ? `<button type="button" data-act="open-journal" data-uuid="${e(o.journal)}">${icon("fa-solid fa-book-open")} Diário</button>` : ""}
    </div>
  </div>`;
}

export const distanceLine = (label, text) => `<p class="lsm-dist">${icon("fa-solid fa-ruler")} <b>${e(label)}</b><br>${e(text)}</p>`;

export { fmt };
