// Formato, fechas y apariencia de categorías

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const nf = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

/** $1.234.567 (sin decimales). signed=true antepone +/- */
export function money(n, { signed = false, compact = false } = {}) {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  let s;
  if (compact && abs >= 1e6) s = (abs / 1e6).toFixed(abs >= 1e7 ? 0 : 1).replace('.', ',') + ' M';
  else if (compact && abs >= 1e3) s = Math.round(abs / 1e3) + ' mil';
  else s = nf.format(Math.round(abs));
  const sign = v < 0 ? '-' : (signed && v > 0 ? '+' : '');
  return `${sign}$${s}`;
}

export function digitsOnly(s) {
  return String(s || '').replace(/[^\d]/g, '');
}

export function groupDigits(s) {
  const d = digitsOnly(s).replace(/^0+(?=\d)/, '');
  return d ? nf.format(Number(d)) : '';
}

export function pct(x) {
  if (!isFinite(x)) return '—';
  return Math.round(x * 100) + '%';
}

// ---------- fechas (todo en hora local del teléfono)
export function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return isoDate(d);
}
export function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function currentMonthKey() {
  return todayISO().slice(0, 7);
}
export function monthName(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
}
export function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function dayLabel(iso) {
  const d = parseISO(iso);
  const t = todayISO();
  if (iso === t) return 'Hoy';
  if (iso === todayISO(-1)) return 'Ayer';
  return `${DIAS[d.getDay()]}`;
}
/** Fracción del mes transcurrida (0..1) */
export function monthProgress(key) {
  const cur = currentMonthKey();
  if (key < cur) return 1;
  if (key > cur) return 0;
  return new Date().getDate() / daysInMonth(key);
}

// ---------- categorías
// Íconos por palabra clave (el primer término contenido en el nombre gana). Genérico a propósito:
// este archivo es público, así que no lista los nombres exactos de las categorías del usuario.
const ICON_RULES = [
  ['sueldo', '💼'], ['ingreso', '💰'], ['ahorro', '🐷'], ['arriendo', '🏠'], ['mercado', '🛒'],
  ['servicio', '💡'], ['gasolina', '⛽'], ['seguro', '🛡️'], ['soat', '📄'], ['revision', '🔍'],
  ['mantenimiento', '🔧'], ['vehiculo', '🚗'], ['carro', '🚗'], ['apto', '🏢'], ['apartamento', '🏢'],
  ['impuesto', '🧾'], ['iphone', '📱'], ['celular', '📱'], ['salida', '🍽️'], ['restaurante', '🍽️'],
  ['regalo', '🎁'], ['peluquer', '💇‍♀️'], ['ropa', '👗'], ['salud', '🩺'], ['credito', '💳'],
  ['saldo', '💳'], ['gimnasio', '🏋️'], ['mascota', '🐱'], ['educacion', '🎓'], ['viaje', '✈️'],
  ['suscripcion', '🔁'], ['transporte', '🚕'], ['otros', '📦'],
];
const PALETTE = ['#7C5CFF', '#E5484D', '#2F80ED', '#F5A524', '#12A594', '#D6409F', '#8E4EC6',
  '#E54D2E', '#0090FF', '#46A758', '#FFB224', '#6E56CF', '#00A2C7', '#E93D82', '#978365',
  '#3E63DD', '#AB4ABA', '#F76808', '#30A46C', '#5B5BD6', '#CA244D', '#0D74CE', '#7D6E5E'];

export function norm(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function catIcon(name) {
  const n = norm(name);
  const hit = ICON_RULES.find(([k]) => n.includes(k));
  return hit ? hit[1] : '🏷️';
}

const colorCache = new Map();
export function catColor(name, index) {
  const k = norm(name);
  if (!colorCache.has(k)) {
    let i = index;
    if (i == null) {
      let h = 0;
      for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      i = h;
    }
    colorCache.set(k, PALETTE[i % PALETTE.length]);
  }
  return colorCache.get(k);
}
export function registerCategoryColors(categories) {
  categories.forEach((c, i) => { if (!colorCache.has(norm(c.name))) colorCache.set(norm(c.name), PALETTE[i % PALETTE.length]); });
}

export function shortCat(name) {
  // Abreviaturas genéricas para nombres largos (sin listar categorías reales: archivo público).
  if (String(name).length <= 16) return name;
  return String(name)
    .replace(/\bimpuestos?\b/i, 'Imp.')
    .replace(/\bmantenimiento\b/i, 'Mant.')
    .replace(/\s+(de\s+)?mes(es)?\s+anteriores\b/i, '')
    .trim();
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** ok < umbral ≤ warn < 100% = full < over */
export function statusOf(p, umbral) {
  if (!isFinite(p)) return 'none';
  if (p > 1.0005) return 'over';
  if (p >= 0.9995) return 'full';
  if (p >= umbral) return 'warn';
  return 'ok';
}
export const STATUS_RANK = { none: 0, ok: 0, warn: 1, full: 2, over: 3 };
