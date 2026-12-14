// Backends de datos: Google Apps Script (real) o modo demo (localStorage)
import { currentMonthKey, monthName, todayISO, norm } from './format.js';

const LS = {
  settings: 'fin.settings',
  cache: m => `fin.cache.${m}`,
  queue: 'fin.queue',
  demo: 'fin.demo',
  history: 'fin.merchants',
};

export function loadSettings() {
  try {
    return Object.assign({ apiUrl: '', token: '', demo: false, notify: false }, JSON.parse(localStorage.getItem(LS.settings) || '{}'));
  } catch {
    return { apiUrl: '', token: '', demo: false, notify: false };
  }
}
export function saveSettings(s) {
  localStorage.setItem(LS.settings, JSON.stringify(s));
}

export function readCache(month) {
  try { return JSON.parse(localStorage.getItem(LS.cache(month)) || 'null'); } catch { return null; }
}
export function writeCache(month, data) {
  try { localStorage.setItem(LS.cache(month), JSON.stringify(data)); } catch { /* lleno */ }
}

// ---------------------------------------------------------------- Historial de comercios
// comercio -> { categoria, n } para autocompletar y sugerir categoría
export function merchantHistory() {
  try { return JSON.parse(localStorage.getItem(LS.history) || '{}'); } catch { return {}; }
}
export function learnMerchants(txs) {
  const h = merchantHistory();
  for (const t of txs) {
    if (!t.comercio) continue;
    const k = t.comercio.trim();
    const e = h[k] || { categoria: t.categoria, n: 0 };
    e.n += 1;
    e.categoria = t.categoria;
    h[k] = e;
  }
  localStorage.setItem(LS.history, JSON.stringify(h));
}

// ---------------------------------------------------------------- API remota
export class RemoteApi {
  constructor(url, token) {
    this.url = url.trim();
    this.token = token.trim();
  }
  async call(action, payload = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try {
      // text/plain evita el "preflight" CORS que Apps Script no responde
      res = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ token: this.token, action }, payload)),
        redirect: 'follow',
        signal: ctrl.signal,
      });
    } catch (err) {
      const e = new Error(err.name === 'AbortError' ? 'Tiempo de espera agotado' : 'Sin conexión con Google');
      e.offline = true;
      throw e;
    } finally {
      clearTimeout(timer);
    }
    let data;
    try {
      data = await res.json();
    } catch {
      throw new Error('Respuesta inesperada de Apps Script. ¿La URL termina en /exec y el acceso es "Cualquier usuario"?');
    }
    if (!data.ok) throw new Error(data.error || 'Error desconocido');
    return data;
  }
  ping() { return this.call('ping'); }
  bootstrap(month) { return this.call('bootstrap', { month }); }
  add(tx) { return this.call('add', { tx }); }
  update(tx, month) { return this.call('update', { tx, month }); }
  remove(id, month) { return this.call('delete', { id, month }); }
}

// ---------------------------------------------------------------- Modo demo
const DEMO_CATS = [
  // Datos ficticios: no corresponden a ningún presupuesto real.
  ['Sueldo', 'Ingreso', 6500000], ['Otros ingresos', 'Ingreso', 0],
  ['Arriendo', 'Gasto', 1850000], ['Mercado', 'Gasto', 1050000], ['Servicios', 'Gasto', 430000],
  ['Transporte', 'Gasto', 320000], ['Salidas', 'Gasto', 450000], ['Salud', 'Gasto', 230000],
  ['Ropa', 'Gasto', 190000], ['Regalos', 'Gasto', 120000], ['Seguros', 'Gasto', 160000],
  ['Gimnasio', 'Gasto', 90000], ['Suscripciones', 'Gasto', 70000], ['Mascotas', 'Gasto', 140000],
  ['Ahorro', 'Gasto', 0], ['Otros', 'Gasto', 210000],
];

function demoSeed() {
  const m = currentMonthKey();
  const day = d => `${m}-${String(Math.min(d, Number(todayISO().slice(8)))).padStart(2, '0')}`;
  const tx = [
    [1, -6500000, 'Empresa', 'Sueldo', 'Nómina', ''],
    [1, 1850000, 'Arrendador', 'Arriendo', 'Arriendo del mes', 'Transferencia'],
    [2, 236400, 'Supermercado', 'Mercado', 'Mercado semanal', ''],
    [3, 64000, 'Taxi', 'Transporte', 'Viajes de la semana', ''],
    [4, 58000, 'Domicilios', 'Salidas', 'Domicilio', ''],
    [5, 198000, 'Empresa de energía', 'Servicios', 'Energía y agua', ''],
    [6, 312500, 'Supermercado', 'Mercado', 'Mercado quincenal', ''],
    [7, 125000, 'Restaurante', 'Salidas', 'Cena', ''],
    [8, 160000, 'Aseguradora', 'Seguros', 'Cuota', ''],
    [9, 87000, 'Droguería', 'Salud', 'Medicamentos', ''],
    [10, 240000, 'Supermercado', 'Mercado', 'Mercado', ''],
    [11, 90000, 'Gimnasio', 'Gimnasio', 'Mensualidad', ''],
    [12, 146000, 'Cine', 'Salidas', 'Cine + comida', ''],
    [12, 270000, 'Supermercado', 'Mercado', 'Mercado', ''],
  ].map((r, i) => ({ id: 'demo' + i, fecha: day(r[0]), valor: r[1], comercio: r[2], categoria: r[3], producto: r[4], observaciones: r[5] }));
  return { tx, umbral: 0.9 };
}

export class DemoApi {
  constructor() {
    let db;
    try { db = JSON.parse(localStorage.getItem(LS.demo) || 'null'); } catch { db = null; }
    this.db = db || demoSeed();
    this.save();
  }
  save() { localStorage.setItem(LS.demo, JSON.stringify(this.db)); }
  categories() { return DEMO_CATS.map(([name, tipo, budget]) => ({ name, tipo, budget })); }
  async ping() { return { ok: true, version: 'demo', nombre: 'Demo' }; }
  async bootstrap(month) {
    await new Promise(r => setTimeout(r, 150));
    const cats = this.categories();
    const ing = new Set(cats.filter(c => c.tipo === 'Ingreso').map(c => norm(c.name)));
    const months = {};
    for (const t of this.db.tx) {
      const k = t.fecha.slice(0, 7);
      months[k] = months[k] || { key: k, name: monthName(k), gastado: 0, ingresos: 0 };
      if (ing.has(norm(t.categoria))) months[k].ingresos += -t.valor; else months[k].gastado += t.valor;
    }
    return {
      ok: true, version: 'demo', nombre: 'Demo', persona: 'Demo', umbral: this.db.umbral, sheetUrl: '',
      month: { key: month, name: monthName(month), exists: true },
      categories: cats,
      transactions: this.db.tx.filter(t => t.fecha.startsWith(month)),
      year: Object.values(months).sort((a, b) => a.key.localeCompare(b.key)),
    };
  }
  sign(tx) {
    const monto = Math.abs(Number(tx.monto));
    return (tx.tipo === 'ingreso' || tx.tipo === 'devolucion') ? -monto : monto;
  }
  async add(tx) {
    const t = { id: 'd' + Date.now().toString(36), fecha: tx.fecha, valor: this.sign(tx), comercio: tx.comercio, categoria: tx.categoria, producto: tx.producto, observaciones: tx.observaciones };
    this.db.tx.push(t);
    this.save();
    return { ok: true, tx: t, alerts: [] };
  }
  async update(tx) {
    const i = this.db.tx.findIndex(t => t.id === tx.id);
    if (i < 0) throw new Error('No encontrado');
    this.db.tx[i] = { id: tx.id, fecha: tx.fecha, valor: this.sign(tx), comercio: tx.comercio, categoria: tx.categoria, producto: tx.producto, observaciones: tx.observaciones };
    this.save();
    return { ok: true, tx: this.db.tx[i], alerts: [] };
  }
  async remove(id) {
    this.db.tx = this.db.tx.filter(t => t.id !== id);
    this.save();
    return { ok: true, id };
  }
  reset() {
    localStorage.removeItem(LS.demo);
    this.db = demoSeed();
    this.save();
  }
}

// ---------------------------------------------------------------- Cola sin conexión
export const Queue = {
  all() { try { return JSON.parse(localStorage.getItem(LS.queue) || '[]'); } catch { return []; } },
  set(q) { localStorage.setItem(LS.queue, JSON.stringify(q)); },
  push(item) { const q = this.all(); q.push(item); this.set(q); },
  size() { return this.all().length; },
  /** Quita de la cola el alta de un movimiento que aún no se envió. */
  dropAdd(tempId) { this.set(this.all().filter(it => !(it.op === 'add' && it.tempId === tempId))); },
  /** Reemplaza los datos de un alta pendiente (edición sin conexión). */
  patchAdd(tempId, tx) { this.set(this.all().map(it => (it.op === 'add' && it.tempId === tempId) ? Object.assign({}, it, { tx }) : it)); },
  /**
   * Envía los pendientes en orden. Si hay un error se detiene y conserva el resto
   * (nunca se pierde un movimiento). Devuelve { sent, error }.
   */
  async flush(api) {
    let q = this.all();
    let sent = 0;
    while (q.length) {
      const it = q[0];
      try {
        if (it.op === 'add') await api.add(it.tx);
        else if (it.op === 'update') await api.update(it.tx, it.month);
        else if (it.op === 'delete') await api.remove(it.id, it.month);
      } catch (err) {
        return { sent, error: err };
      }
      q.shift();
      this.set(q);
      sent++;
    }
    return { sent, error: null };
  },
};
