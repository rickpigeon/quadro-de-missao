/**
 * Lancer Stelar Map: names for generated stars, planets and stations. Built from syllables and
 * survey designations, so nothing here copies a canon name.
 */
const START = ["Ka", "Ve", "Ras", "Ish", "Or", "Tal", "Mer", "Sev", "Al", "Ny", "Cor", "Hal", "Zan", "Eth", "Ar", "Bel", "Dra", "Ky", "Lu", "Mor", "Qe", "Sar", "Tor", "Ul", "Vy", "Xen", "Yr", "Cae", "Hes", "Io", "Pyr", "Sol", "Ten", "Vel", "Aes", "Nok", "Rha", "Ser", "Thal", "Ond"];
const MID = ["ra", "ve", "li", "sha", "do", "ma", "rin", "te", "lo", "ne", "ka", "ri", "va", "sa", "the", "mi", "ro", "da", "ze", "lu", "", "", ""];
const END = ["mis", "ra", "dor", "nis", "ta", "lon", "ar", "eth", "ia", "on", "ux", "el", "is", "ane", "or", "us", "ka", "ae", "ion", "ir", "eon", "a", "ys", "ost"];
const GREEK = ["Alfa", "Beta", "Gama", "Delta", "Épsilon", "Zeta", "Eta", "Teta", "Iota", "Kappa", "Lambda", "Mu", "Nu", "Ômicron", "Sigma", "Tau", "Ípsilon", "Fi", "Ômega"];
const SURVEY = ["UCS", "LRX", "NHP", "BKS", "DSR", "OMX", "KTB", "TRS"];
const NEW = ["Nova", "Nova", "Porto", "Novo", "Alto", "Baixo"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV"];

const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export function word(r) {
  const w = pick(r, START) + pick(r, MID) + pick(r, END);
  return cap(w.replace(/(.)\1\1+/g, "$1$1"));
}

export function systemName(r) {
  const roll = r();
  if ( roll < 0.5 ) return word(r);
  if ( roll < 0.72 ) return `${pick(r, SURVEY)}-${Math.floor(100 + r() * 8900)}`;
  if ( roll < 0.9 ) return `${pick(r, GREEK)} ${word(r)}`;
  return `${pick(r, NEW)} ${word(r)}`;
}

export function planetName(r, system, index, { unique = 0.3 } = {}) {
  if ( r() < unique ) return word(r);
  return `${system} ${ROMAN[index] ?? index + 1}`;
}

export function moonName(r, planet, index) {
  if ( r() < 0.45 ) return word(r);
  return `${planet}-${String.fromCharCode(97 + index)}`;
}

export function stationName(r, near) {
  const kinds = ["Estação", "Anel", "Doca", "Posto", "Plataforma", "Cidadela"];
  return `${pick(r, kinds)} ${r() < 0.5 ? word(r) : near}`;
}

export function gateName(r, system) {
  return r() < 0.6 ? `Portão de blink de ${system}` : `Blink ${system}-${Math.floor(1 + r() * 9)}`;
}

export function sectorName(r) {
  const kinds = ["Setor", "Aglomerado", "Fronteira", "Braço", "Marca", "Extensão"];
  return `${pick(r, kinds)} ${word(r)}`;
}

export function anomalyName(r) {
  const kinds = ["Anomalia", "Fenda", "Zona morta", "Eco", "Silêncio"];
  return `${pick(r, kinds)} ${word(r)}`;
}

export function nebulaName(r) {
  return `Nebulosa ${word(r)}`;
}
