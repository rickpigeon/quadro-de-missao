/**
 * Lancer Stelar Map: what can go on a map. One table per kind of thing, and one field list per type
 * that drives both the normalisation of stored data and the inspector of the GM.
 *
 * Field kinds:
 *   str, text, num, bool, color (nullable), pick (from `table`), faction, ref (another object), map, journal, seed
 */

/* ---------------------------------------------------------------------------------------------- */
/* Variants                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

export const STAR_VARIANTS = {
  G: { label: "Amarela (classe G, tipo Sol)", c1: "#ffe7a3", c2: "#ffb547", r: 30 },
  K: { label: "Laranja (classe K)", c1: "#ffc27a", c2: "#ff8a30", r: 26 },
  M: { label: "Anã vermelha (classe M)", c1: "#ff8a5c", c2: "#e0401f", r: 20 },
  F: { label: "Branco-amarelada (classe F)", c1: "#fff6e0", c2: "#ffd98a", r: 32 },
  A: { label: "Branca (classe A)", c1: "#e8eeff", c2: "#a9c0ff", r: 34 },
  B: { label: "Azul-branca (classe B)", c1: "#c4d4ff", c2: "#7f9fff", r: 40 },
  O: { label: "Azul (classe O)", c1: "#a8bfff", c2: "#5f86ff", r: 46 },
  gigante: { label: "Gigante vermelha", c1: "#ff7a4a", c2: "#c8301a", r: 72 },
  supergigante: { label: "Supergigante azul", c1: "#b0c8ff", c2: "#4a70ff", r: 92 },
  ana_branca: { label: "Anã branca", c1: "#f4f8ff", c2: "#b8d0ff", r: 9 },
  ana_marrom: { label: "Anã marrom", c1: "#b0583e", c2: "#5a2018", r: 14, glow: 0.4 }
};

/**
 * `sv` = surface programme of the shader (see render/gl.mjs):
 * 0 garden, 1 ocean, 2 jungle, 3 desert, 4 rock, 5 ice, 6 tundra, 7 lava, 8 toxic, 9 city, 10 shattered,
 * 11 crystal, 14 gas giant, 15 ice giant, 16 hot giant.
 */
export const PLANET_VARIANTS = {
  terrestre: { label: "Terrestre (jardim)", sv: 0, c1: "#1d4f8f", c2: "#4f7f3a", c3: "#8c7a5a", atmo: "#7fb8ff", atmoStr: 0.8, clouds: 0.5, r: 12 },
  oceanico: { label: "Oceânico", sv: 1, c1: "#123f7a", c2: "#3f8a6a", c3: "#d9cfa0", atmo: "#8fc8ff", atmoStr: 0.9, clouds: 0.6, r: 13 },
  selva: { label: "Selva", sv: 2, c1: "#1d4a6b", c2: "#2f6b2a", c3: "#6a9a34", atmo: "#9fe0a0", atmoStr: 0.85, clouds: 0.65, r: 12 },
  deserto: { label: "Deserto", sv: 3, c1: "#d9a65f", c2: "#b5763a", c3: "#7a4a2a", atmo: "#f0c890", atmoStr: 0.5, clouds: 0.06, r: 11 },
  arido: { label: "Árido / rochoso", sv: 4, c1: "#8a7b6c", c2: "#5e544b", c3: "#b0a08a", atmo: "#c8b8a0", atmoStr: 0.12, clouds: 0, r: 9 },
  gelo: { label: "Gelo", sv: 5, c1: "#e4f0fa", c2: "#9cc4e4", c3: "#5f8fb8", atmo: "#cfe8ff", atmoStr: 0.5, clouds: 0.15, r: 10 },
  tundra: { label: "Tundra", sv: 6, c1: "#28506e", c2: "#7f8f7a", c3: "#e8f0f4", atmo: "#bcd8f0", atmoStr: 0.6, clouds: 0.4, r: 11 },
  lava: { label: "Vulcânico / lava", sv: 7, c1: "#2a1a16", c2: "#ff6a1a", c3: "#5a2a1a", atmo: "#ff8a4a", atmoStr: 0.5, clouds: 0.12, emit: 1, r: 10 },
  toxico: { label: "Tóxico", sv: 8, c1: "#a8b83a", c2: "#5f6e1c", c3: "#e0d070", atmo: "#c8e050", atmoStr: 0.9, clouds: 0, r: 12 },
  ecumenopolis: { label: "Ecumenópolis (planeta-cidade)", sv: 9, c1: "#4a4e58", c2: "#262930", c3: "#ffd27a", atmo: "#a0b8ff", atmoStr: 0.7, clouds: 0.25, emit: 1, r: 12 },
  destruido: { label: "Destruído / estilhaçado", sv: 10, c1: "#4a3a34", c2: "#ff5a20", c3: "#1a1210", atmo: "#ff6a3a", atmoStr: 0.2, clouds: 0, emit: 1, r: 11, debris: true },
  cristalino: { label: "Cristalino (paracausal)", sv: 11, c1: "#5ad8e8", c2: "#8a5ae8", c3: "#e0f8ff", atmo: "#a0f0ff", atmoStr: 0.7, clouds: 0, r: 10 },
  gasoso: { label: "Gigante gasoso", sv: 14, c1: "#dcbc8e", c2: "#a8744a", c3: "#f2e4c6", atmo: "#f0d8b0", atmoStr: 0.6, clouds: 0, r: 26, gas: true },
  gelado: { label: "Gigante gelado", sv: 15, c1: "#86bee4", c2: "#4a80b8", c3: "#d0ecfa", atmo: "#a8d8ff", atmoStr: 0.7, clouds: 0, r: 22, gas: true },
  quente: { label: "Júpiter quente", sv: 16, c1: "#c8502a", c2: "#5a2216", c3: "#ffb070", atmo: "#ff8050", atmoStr: 0.8, clouds: 0, emit: 0.5, r: 24, gas: true }
};

export const MOON_VARIANTS = {
  rochosa: { label: "Rochosa", sv: 4, c1: "#9a948c", c2: "#5e5a55", c3: "#c8c2b8", atmo: "#c8c8c8", atmoStr: 0, clouds: 0, r: 4 },
  gelada: { label: "Gelada", sv: 5, c1: "#e8f2fa", c2: "#a8c8e0", c3: "#7aa0c0", atmo: "#d8ecff", atmoStr: 0.15, clouds: 0, r: 4 },
  vulcanica: { label: "Vulcânica", sv: 7, c1: "#3a2a1e", c2: "#ffb030", c3: "#8a6a2a", atmo: "#ffc070", atmoStr: 0.15, clouds: 0, emit: 1, r: 4 },
  poeirenta: { label: "Poeirenta", sv: 3, c1: "#c09a70", c2: "#8a6a4a", c3: "#5a4232", atmo: "#e0c0a0", atmoStr: 0.1, clouds: 0, r: 4 },
  habitada: { label: "Habitável", sv: 0, c1: "#1d4f8f", c2: "#5a8a44", c3: "#9a8a6a", atmo: "#8fc0ff", atmoStr: 0.6, clouds: 0.35, r: 5 }
};

export const STATION_VARIANTS = {
  anel: { label: "Estação em anel" },
  torre: { label: "Torre orbital / elevador" },
  estaleiro: { label: "Estaleiro" },
  posto: { label: "Posto avançado" },
  cidade: { label: "Cidade-nave (frota civil)" }
};

export const ANOMALY_VARIANTS = {
  paracausal: { label: "Anomalia paracausal", color: "#b06cff" },
  fenda: { label: "Fenda no blinkspace", color: "#ff4a6a" },
  distorcao: { label: "Distorção / interferência", color: "#4fe0ff" },
  minhoca: { label: "Buraco de minhoca", color: "#7a8aff" }
};

/* ---------------------------------------------------------------------------------------------- */
/* Lines, regions, factions, themes                                                                 */
/* ---------------------------------------------------------------------------------------------- */

export const ROUTE_STYLES = {
  blink: { label: "Corredor de blink (entre portões)", color: "#4fd1ff", width: 2, dash: [2, 9], pulse: true },
  nearlight: { label: "Rota nearlight (abaixo da luz)", color: "#d8e0ea", width: 1.5, dash: [10, 8], pulse: false },
  comercial: { label: "Rota comercial", color: "#f0c050", width: 2, dash: [1, 6], pulse: true },
  militar: { label: "Linha militar / patrulha", color: "#e05050", width: 2, dash: [16, 6], pulse: false },
  perigosa: { label: "Rota perigosa", color: "#ff8a30", width: 2, dash: [6, 4, 1, 4], pulse: false },
  omninet: { label: "Enlace do omninet", color: "#7fffb0", width: 1, dash: [1, 4], pulse: true },
  livre: { label: "Linha simples", color: "#ffffff", width: 1.5, dash: [], pulse: false }
};

export const REGION_BORDERS = {
  tracejada: "Tracejada",
  solida: "Contínua",
  brilho: "Brilhante",
  nenhuma: "Sem borda"
};

export const LABEL_MODES = {
  auto: "Automático (conforme o zoom)",
  sempre: "Sempre",
  nunca: "Nunca"
};

/** Lancer factions. Manufacturer colours are the Lancer system's own CSS variables. */
export const DEFAULT_FACTIONS = [
  { id: "union", name: "Union", color: "#6fa8dc" },
  { id: "gms", name: "GMS", color: "#991e2a" },
  { id: "ipsn", name: "IPS-N", color: "#1662b8" },
  { id: "ssc", name: "SSC", color: "#d1920a" },
  { id: "horus", name: "HORUS", color: "#00a256" },
  { id: "ha", name: "Harrison Armory", color: "#6e4373" },
  { id: "ktb", name: "Karrakin Trade Baronies", color: "#c8553d" },
  { id: "aun", name: "Aunic Ascendancy", color: "#2fb5b0" },
  { id: "diaspora", name: "Diáspora / independentes", color: "#9aa6b2" },
  { id: "hostil", name: "Hostil / piratas", color: "#d9463b" }
];

export const THEMES = {
  abismo: { label: "Abismo (azul e violeta)", bg: ["#03050a", "#080d1a"], neb: ["#1d2f66", "#43175a"], star: "#dfe8ff" },
  cobalto: { label: "Cobalto", bg: ["#020611", "#071631"], neb: ["#1a4a9a", "#0d7a8a"], star: "#d8ecff" },
  rubro: { label: "Rubro", bg: ["#0a0305", "#1a0710"], neb: ["#8a1a2a", "#c8501a"], star: "#ffe0d0" },
  esmeralda: { label: "Esmeralda", bg: ["#02080a", "#04161a"], neb: ["#0d6a5a", "#1a3a7a"], star: "#e0fff4" },
  dourado: { label: "Dourado", bg: ["#0a0804", "#17110a"], neb: ["#8a5a1a", "#5a1a4a"], star: "#fff2d8" },
  violeta: { label: "Violeta", bg: ["#06030c", "#120a22"], neb: ["#5a2a9a", "#c83a8a"], star: "#f0e0ff" },
  tatico: { label: "Tático (tela de comando)", bg: ["#030a0c", "#071518"], neb: ["#0d4a4a", "#103a5a"], star: "#d0fff8" },
  vazio: { label: "Vazio (só estrelas)", bg: ["#000000", "#04050a"], neb: null, star: "#ffffff" }
};

export const GRIDS = {
  nenhuma: "Sem grade",
  quadrada: "Quadriculada (com coordenadas)",
  hex: "Hexagonal",
  polar: "Anéis a partir do centro"
};

/** 1 map unit of each kind, in light years. */
export const UNITS = {
  al: { label: "anos-luz", short: "al", ly: 1 },
  pc: { label: "parsecs", short: "pc", ly: 3.26156 },
  ua: { label: "unidades astronômicas", short: "UA", ly: 1 / 63241.077 }
};

/* ---------------------------------------------------------------------------------------------- */
/* Types                                                                                            */
/* ---------------------------------------------------------------------------------------------- */

const ORBIT = { key: "orbit", kind: "orbit", group: "Órbita" };
const SEED = { key: "seed", kind: "seed", label: "Semente da aparência", group: "Aparência" };

/** Fields every object has. */
export const COMMON_FIELDS = [
  { key: "name", kind: "str", def: "", label: "Nome", group: "Geral", max: 120 },
  { key: "faction", kind: "faction", def: "", label: "Facção", group: "Geral" },
  { key: "label", kind: "pick", table: LABEL_MODES, def: "auto", label: "Nome no mapa", group: "Geral" },
  { key: "hidden", kind: "bool", def: false, label: "Oculto dos jogadores", group: "Geral" },
  { key: "unknown", kind: "bool", def: false, label: "Desconhecido (jogadores veem só um sinal)", group: "Geral" },
  { key: "link", kind: "map", def: "", label: "Abre o mapa", group: "Geral" },
  { key: "journal", kind: "journal", def: "", label: "Diário ligado", group: "Notas" },
  { key: "desc", kind: "text", def: "", label: "Descrição (jogadores veem)", group: "Notas", max: 8000 },
  { key: "gm", kind: "text", def: "", label: "Notas do mestre", group: "Notas", max: 8000 }
];

const planetFields = variants => [
  { key: "variant", kind: "pick", table: variants, def: Object.keys(variants)[0], label: "Tipo", group: "Aparência" },
  { key: "r", kind: "num", def: null, min: 0.3, max: 600, step: 0.1, label: "Raio", group: "Aparência" },
  SEED,
  { key: "color", kind: "color", def: null, label: "Cor 1", group: "Aparência" },
  { key: "color2", kind: "color", def: null, label: "Cor 2", group: "Aparência" },
  { key: "color3", kind: "color", def: null, label: "Cor 3", group: "Aparência" },
  { key: "atmo", kind: "color", def: null, label: "Cor da atmosfera", group: "Aparência" },
  { key: "atmoStr", kind: "num", def: null, min: 0, max: 2, step: 0.05, label: "Atmosfera", group: "Aparência" },
  { key: "clouds", kind: "num", def: null, min: 0, max: 1, step: 0.05, label: "Nuvens", group: "Aparência" },
  { key: "emit", kind: "num", def: null, min: 0, max: 1.5, step: 0.05, label: "Luzes / brilho no lado noturno", group: "Aparência" },
  { key: "spin", kind: "num", def: 0.25, min: -3, max: 3, step: 0.05, label: "Rotação", group: "Aparência" },
  { key: "tilt", kind: "num", def: 12, min: -80, max: 80, step: 1, label: "Inclinação do eixo (°)", group: "Aparência" },
  { key: "rings", kind: "bool", def: false, label: "Anéis", group: "Anéis" },
  { key: "ringIn", kind: "num", def: 1.5, min: 1.05, max: 4, step: 0.05, label: "Anel: início (× raio)", group: "Anéis" },
  { key: "ringOut", kind: "num", def: 2.4, min: 1.1, max: 6, step: 0.05, label: "Anel: fim (× raio)", group: "Anéis" },
  { key: "ringColor", kind: "color", def: null, label: "Anel: cor", group: "Anéis" },
  { key: "ringIncl", kind: "num", def: 24, min: 2, max: 88, step: 1, label: "Anel: abertura (0 = de perfil, 90 = de frente)", group: "Anéis" },
  { key: "moonlets", kind: "num", def: 0, min: 0, max: 8, step: 1, label: "Luas pequenas decorativas", group: "Anéis" },
  ORBIT
];

export const TYPES = {
  star: {
    label: "Estrela", icon: "fa-solid fa-sun", cat: "estrelas", gl: true, lightSource: true, important: true,
    variants: STAR_VARIANTS,
    fields: [
      { key: "variant", kind: "pick", table: STAR_VARIANTS, def: "G", label: "Classe", group: "Aparência" },
      { key: "r", kind: "num", def: null, min: 0.5, max: 2000, step: 0.5, label: "Raio", group: "Aparência" },
      SEED,
      { key: "color", kind: "color", def: null, label: "Cor da superfície", group: "Aparência" },
      { key: "color2", kind: "color", def: null, label: "Cor do brilho", group: "Aparência" },
      { key: "glow", kind: "num", def: null, min: 0, max: 3, step: 0.05, label: "Brilho / coroa", group: "Aparência" },
      { key: "spikes", kind: "bool", def: true, label: "Raios de difração", group: "Aparência" },
      { key: "zone", kind: "bool", def: false, label: "Mostrar zona habitável", group: "Aparência" },
      ORBIT
    ]
  },
  neutron: {
    label: "Pulsar / estrela de nêutrons", icon: "fa-solid fa-atom", cat: "estrelas", gl: true, lightSource: true, important: true,
    fields: [
      { key: "r", kind: "num", def: 6, min: 0.3, max: 300, step: 0.1, label: "Raio", group: "Aparência" },
      { key: "color", kind: "color", def: "#d8f0ff", label: "Cor", group: "Aparência" },
      { key: "color2", kind: "color", def: "#6fb8ff", label: "Cor dos feixes", group: "Aparência" },
      { key: "spin", kind: "num", def: 1.6, min: 0, max: 8, step: 0.1, label: "Giro dos feixes", group: "Aparência" },
      SEED, ORBIT
    ]
  },
  blackhole: {
    label: "Buraco negro", icon: "fa-solid fa-circle-dot", cat: "estrelas", gl: true, important: true,
    fields: [
      { key: "r", kind: "num", def: 16, min: 0.5, max: 2000, step: 0.5, label: "Raio do horizonte", group: "Aparência" },
      { key: "color", kind: "color", def: "#ffd9a0", label: "Disco (interno)", group: "Aparência" },
      { key: "color2", kind: "color", def: "#ff6a20", label: "Disco (externo)", group: "Aparência" },
      { key: "tilt", kind: "num", def: 74, min: 0, max: 86, step: 1, label: "Inclinação do disco (°)", group: "Aparência" },
      { key: "spin", kind: "num", def: 1, min: 0, max: 4, step: 0.05, label: "Giro do disco", group: "Aparência" },
      SEED, ORBIT
    ]
  },
  planet: { label: "Planeta", icon: "fa-solid fa-earth-americas", cat: "planetas", gl: true, variants: PLANET_VARIANTS, fields: planetFields(PLANET_VARIANTS) },
  moon: { label: "Lua", icon: "fa-solid fa-moon", cat: "planetas", gl: true, variants: MOON_VARIANTS, fields: planetFields(MOON_VARIANTS) },
  belt: {
    label: "Cinturão de asteroides", icon: "fa-solid fa-ring", cat: "pequenos",
    fields: [
      { key: "p", kind: "ref", def: "", label: "Centro (objeto)", group: "Forma", filter: "center" },
      { key: "R", kind: "num", def: 160, min: 2, max: 50000, step: 1, label: "Raio do cinturão", group: "Forma" },
      { key: "w", kind: "num", def: 24, min: 1, max: 20000, step: 1, label: "Largura", group: "Forma" },
      { key: "dens", kind: "num", def: 1, min: 0.1, max: 3, step: 0.05, label: "Densidade", group: "Forma" },
      { key: "rock", kind: "num", def: 1, min: 0.2, max: 5, step: 0.05, label: "Tamanho das rochas", group: "Forma" },
      { key: "s", kind: "num", def: 0.4, min: -10, max: 10, step: 0.05, label: "Velocidade", group: "Forma" },
      { key: "color", kind: "color", def: "#9a8a78", label: "Cor", group: "Forma" },
      SEED
    ]
  },
  field: {
    label: "Campo de asteroides", icon: "fa-solid fa-cookie", cat: "pequenos",
    fields: [
      { key: "r", kind: "num", def: 40, min: 2, max: 20000, step: 1, label: "Raio do campo", group: "Forma" },
      { key: "dens", kind: "num", def: 1, min: 0.1, max: 3, step: 0.05, label: "Densidade", group: "Forma" },
      { key: "rock", kind: "num", def: 1, min: 0.2, max: 5, step: 0.05, label: "Tamanho das rochas", group: "Forma" },
      { key: "s", kind: "num", def: 0.6, min: -10, max: 10, step: 0.05, label: "Giro", group: "Forma" },
      { key: "color", kind: "color", def: "#8a7d70", label: "Cor", group: "Forma" },
      SEED, ORBIT
    ]
  },
  comet: {
    label: "Cometa", icon: "fa-solid fa-meteor", cat: "pequenos",
    fields: [
      { key: "r", kind: "num", def: 2.5, min: 0.3, max: 200, step: 0.1, label: "Núcleo", group: "Aparência" },
      { key: "tail", kind: "num", def: 10, min: 1, max: 60, step: 0.5, label: "Cauda (× núcleo)", group: "Aparência" },
      { key: "color", kind: "color", def: "#bfe8ff", label: "Cor", group: "Aparência" },
      SEED, ORBIT
    ]
  },
  gate: {
    label: "Portão de blink", icon: "fa-solid fa-dharmachakra", cat: "estruturas", important: true,
    fields: [
      { key: "r", kind: "num", def: 9, min: 0.5, max: 400, step: 0.5, label: "Tamanho", group: "Aparência" },
      { key: "color", kind: "color", def: "#4fd1ff", label: "Cor", group: "Aparência" },
      { key: "active", kind: "bool", def: true, label: "Ativo", group: "Aparência" },
      ORBIT
    ]
  },
  station: {
    label: "Estação", icon: "fa-solid fa-satellite", cat: "estruturas", important: true, variants: STATION_VARIANTS,
    fields: [
      { key: "variant", kind: "pick", table: STATION_VARIANTS, def: "anel", label: "Tipo", group: "Aparência" },
      { key: "r", kind: "num", def: 6, min: 0.5, max: 400, step: 0.5, label: "Tamanho", group: "Aparência" },
      { key: "color", kind: "color", def: "#c8d4e0", label: "Cor", group: "Aparência" },
      ORBIT
    ]
  },
  fleet: {
    label: "Frota", icon: "fa-solid fa-jet-fighter", cat: "estruturas",
    fields: [
      { key: "r", kind: "num", def: 7, min: 0.5, max: 400, step: 0.5, label: "Tamanho", group: "Aparência" },
      { key: "count", kind: "num", def: 5, min: 1, max: 24, step: 1, label: "Naves", group: "Aparência" },
      { key: "color", kind: "color", def: null, label: "Cor (vazio = da facção)", group: "Aparência" },
      { key: "trail", kind: "bool", def: false, label: "Deixar rastro ao viajar", group: "Aparência" },
      ORBIT
    ]
  },
  ship: {
    label: "Nave do grupo", icon: "fa-solid fa-shuttle-space", cat: "estruturas", important: true,
    fields: [
      { key: "r", kind: "num", def: 5, min: 0.3, max: 300, step: 0.1, label: "Tamanho", group: "Aparência" },
      { key: "color", kind: "color", def: "#ffd34d", label: "Cor", group: "Aparência" },
      { key: "trail", kind: "bool", def: true, label: "Deixar rastro ao viajar", group: "Aparência" },
      ORBIT
    ]
  },
  beacon: {
    label: "Retransmissor do omninet / sinalizador", icon: "fa-solid fa-tower-broadcast", cat: "estruturas",
    fields: [
      { key: "r", kind: "num", def: 4, min: 0.3, max: 300, step: 0.1, label: "Tamanho", group: "Aparência" },
      { key: "color", kind: "color", def: "#7fffb0", label: "Cor", group: "Aparência" },
      ORBIT
    ]
  },
  wreck: {
    label: "Destroços / casco", icon: "fa-solid fa-explosion", cat: "estruturas",
    fields: [
      { key: "r", kind: "num", def: 6, min: 0.3, max: 400, step: 0.1, label: "Tamanho", group: "Aparência" },
      { key: "color", kind: "color", def: "#9a8f84", label: "Cor", group: "Aparência" },
      SEED, ORBIT
    ]
  },
  nebula: {
    label: "Nebulosa", icon: "fa-solid fa-cloud", cat: "fenomenos",
    fields: [
      { key: "r", kind: "num", def: 220, min: 10, max: 100000, step: 1, label: "Raio", group: "Aparência" },
      { key: "color", kind: "color", def: "#3a6cff", label: "Cor 1", group: "Aparência" },
      { key: "color2", kind: "color", def: "#c03aa0", label: "Cor 2", group: "Aparência" },
      { key: "dens", kind: "num", def: 1, min: 0.1, max: 2.5, step: 0.05, label: "Densidade", group: "Aparência" },
      { key: "spin", kind: "num", def: 0.3, min: -3, max: 3, step: 0.05, label: "Movimento", group: "Aparência" },
      SEED
    ]
  },
  anomaly: {
    label: "Anomalia", icon: "fa-solid fa-hurricane", cat: "fenomenos", variants: ANOMALY_VARIANTS,
    fields: [
      { key: "variant", kind: "pick", table: ANOMALY_VARIANTS, def: "paracausal", label: "Tipo", group: "Aparência" },
      { key: "r", kind: "num", def: 14, min: 0.5, max: 2000, step: 0.5, label: "Raio", group: "Aparência" },
      { key: "color", kind: "color", def: null, label: "Cor", group: "Aparência" },
      SEED, ORBIT
    ]
  },
  label: {
    label: "Texto", icon: "fa-solid fa-font", cat: "anotacoes",
    fields: [
      { key: "size", kind: "num", def: 28, min: 2, max: 5000, step: 1, label: "Tamanho da letra", group: "Aparência" },
      { key: "color", kind: "color", def: "#cfe6ff", label: "Cor", group: "Aparência" },
      { key: "rot", kind: "num", def: 0, min: -180, max: 180, step: 1, label: "Giro (°)", group: "Aparência" },
      { key: "spacing", kind: "num", def: 0.3, min: 0, max: 2, step: 0.05, label: "Espaçamento", group: "Aparência" }
    ]
  },
  region: {
    label: "Região / setor", icon: "fa-solid fa-draw-polygon", cat: "anotacoes",
    fields: [
      { key: "color", kind: "color", def: null, label: "Cor (vazio = da facção)", group: "Aparência" },
      { key: "opacity", kind: "num", def: 0.12, min: 0, max: 0.8, step: 0.01, label: "Preenchimento", group: "Aparência" },
      { key: "border", kind: "pick", table: REGION_BORDERS, def: "tracejada", label: "Borda", group: "Aparência" },
      { key: "smooth", kind: "bool", def: true, label: "Cantos arredondados", group: "Aparência" },
      { key: "size", kind: "num", def: 0, min: 0, max: 5000, step: 1, label: "Tamanho do nome (0 = automático)", group: "Aparência" }
    ]
  },
  route: {
    label: "Rota", icon: "fa-solid fa-route", cat: "anotacoes",
    fields: [
      { key: "style", kind: "pick", table: Object.fromEntries(Object.entries(ROUTE_STYLES).map(([k, v]) => [k, v.label])), def: "blink", label: "Tipo de rota", group: "Aparência" },
      { key: "color", kind: "color", def: null, label: "Cor", group: "Aparência" },
      { key: "width", kind: "num", def: null, min: 0.5, max: 12, step: 0.5, label: "Espessura (px)", group: "Aparência" },
      { key: "curve", kind: "num", def: 0, min: -1, max: 1, step: 0.05, label: "Curvatura", group: "Aparência" },
      { key: "info", kind: "bool", def: false, label: "Mostrar distância", group: "Aparência" },
      { key: "a", kind: "ref", def: "", label: "Ponta A (objeto)", group: "Pontas" },
      { key: "b", kind: "ref", def: "", label: "Ponta B (objeto)", group: "Pontas" }
    ]
  }
};

/** Point objects (everything with an x/y and a size). */
export const POINT_TYPES = new Set(Object.keys(TYPES).filter(t => !["region", "route", "label"].includes(t)));

/** Things that can be the centre of an orbit. */
export const ORBIT_CENTERS = new Set(["star", "neutron", "blackhole", "planet", "moon", "station", "gate", "anomaly", "field"]);

/** Things a planet looks for as its light. */
export const LIGHT_TYPES = new Set(["star", "neutron"]);

/* ---------------------------------------------------------------------------------------------- */
/* The GM's palette                                                                                 */
/* ---------------------------------------------------------------------------------------------- */

export const CATEGORIES = {
  estrelas: { label: "Estrelas", icon: "fa-solid fa-sun" },
  planetas: { label: "Planetas e luas", icon: "fa-solid fa-earth-americas" },
  pequenos: { label: "Asteroides e cometas", icon: "fa-solid fa-meteor" },
  estruturas: { label: "Portões, estações e naves", icon: "fa-solid fa-satellite" },
  fenomenos: { label: "Nebulosas e anomalias", icon: "fa-solid fa-hurricane" },
  anotacoes: { label: "Texto", icon: "fa-solid fa-font" }
};

/** Palette entries: "type" or "type:variant". */
export function paletteEntries() {
  const out = [];
  for ( const [type, def] of Object.entries(TYPES) ) {
    if ( type === "region" || type === "route" ) continue;
    if ( def.variants ) {
      for ( const [key, v] of Object.entries(def.variants) ) out.push({ key: `${type}:${key}`, type, variant: key, label: v.label, cat: def.cat, typeLabel: def.label });
    }
    else out.push({ key: type, type, variant: null, label: def.label, cat: def.cat, typeLabel: def.label });
  }
  return out;
}

/** Default look of a variant (stars/planets/moons). */
export function variantOf(o) {
  const table = TYPES[o?.type]?.variants;
  if ( !table ) return null;
  return table[o.variant] ?? Object.values(table)[0];
}

/** Effective radius in map units (before the map's body scale). */
export function baseRadius(o) {
  if ( Number.isFinite(o?.r) && o.r > 0 ) return o.r;
  const v = variantOf(o);
  if ( v?.r ) return v.r;
  const def = TYPES[o?.type]?.fields.find(f => f.key === "r")?.def;
  return Number.isFinite(def) ? def : 8;
}
