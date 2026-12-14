// Finanzas · app principal
import {
  money, pct, esc, groupDigits, digitsOnly, todayISO, currentMonthKey, monthName, shiftMonth,
  daysInMonth, dayLabel, monthProgress, catIcon, catColor, registerCategoryColors, shortCat, norm,
  statusOf, STATUS_RANK, MESES, parseISO,
} from './format.js';
import { donut, bars, paceChart, ring } from './charts.js';
import {
  loadSettings, saveSettings, readCache, writeCache, RemoteApi, DemoApi, Queue,
  merchantHistory, learnMerchants,
} from './api.js';

const APP_VERSION = '1.1.2';
const $ = (sel, root = document) => root.querySelector(sel);

const S = {
  settings: loadSettings(),
  api: null,
  month: currentMonthKey(),
  data: null,
  tab: localStorage.getItem('fin.tab') || 'cats',
  loading: false,
  error: '',
  txFilter: 'all',
  search: '',
  budgetSeg: 'budget',
  online: navigator.onLine,
};

// ============================================================ Inicio
function makeApi() {
  const s = S.settings;
  if (s.demo) return new DemoApi();
  if (s.apiUrl && s.token) return new RemoteApi(s.apiUrl, s.token);
  return null;
}

/**
 * Conexión en un paso: el QR del Sheet abre la app con #conectar=<base64url {u, t}>.
 * El fragmento (#) nunca se envía a GitHub. Solo se usa si la app aún no está conectada,
 * así un ícono viejo en la pantalla de inicio no pisa una conexión nueva.
 */
function importConnectionFromHash() {
  const m = location.hash.match(/conectar=([A-Za-z0-9_-]+)/);
  if (!m) return false;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(b64 + '==='.slice((b64.length + 3) % 4))));
    const { u, t, ts = 0 } = JSON.parse(json);
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(u) || !t) return false;
    const s = S.settings;
    // Un QR más nuevo (p. ej. tras cambiar el token) reemplaza la conexión; uno viejo no.
    if (s.apiUrl && s.token && !s.demo && ts <= (s.connTs || 0)) return false;
    if (s.token === t && s.apiUrl === u && !s.demo) return false;
    S.settings = Object.assign({}, s, { apiUrl: u, token: t, demo: false, connTs: ts });
    saveSettings(S.settings);
    return true;
  } catch {
    return false;
  }
}

async function init() {
  const imported = importConnectionFromHash();
  S.api = makeApi();
  bindStatic();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (!S.api) {
    renderOnboarding();
    return;
  }
  await load();
  flushQueue();
  if (imported) {
    const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    toast(S.error ? 'No se pudo conectar: ' + S.error : (standalone ? '✅ Conectado a tu Google Sheet' : '✅ Conectado. Ahora: Compartir → Agregar a pantalla de inicio'), S.error ? 'error' : 'ok', 8000);
  }
}

async function load({ silent = false } = {}) {
  const month = S.month;
  const cached = readCache(month);
  if (cached && !S.data) { S.data = cached; render(); }
  if (!silent) { S.loading = true; renderHeader(); }
  try {
    const data = await S.api.bootstrap(month);
    if (month !== S.month) return; // el usuario cambió de mes
    S.data = data;
    S.error = '';
    writeCache(month, data);
    registerCategoryColors(data.categories);
    learnMerchants(data.transactions);
  } catch (err) {
    S.error = err.message;
    if (!cached && month === S.month) S.data = emptyData(month);
    if (!silent) toast(err.offline ? 'Sin conexión: mostrando datos guardados' : err.message, 'error');
  } finally {
    S.loading = false;
    render();
  }
}

function emptyData(month) {
  const prev = S.data;
  return {
    ok: true, nombre: prev?.nombre || '', umbral: prev?.umbral || 0.9, sheetUrl: prev?.sheetUrl || '',
    month: { key: month, name: monthName(month), exists: false },
    categories: prev?.categories || [], transactions: [], year: prev?.year || [],
  };
}

async function flushQueue() {
  if (!S.api || !Queue.size() || !navigator.onLine) { renderHeader(); return; }
  const { sent, error } = await Queue.flush(S.api);
  if (sent) { toast(`${sent} movimiento(s) pendiente(s) enviados ✓`); load({ silent: true }); }
  if (error && !error.offline) toast('No se pudo enviar un pendiente: ' + error.message, 'error');
  renderHeader();
}

function goMonth(key) {
  S.month = key;
  S.data = readCache(key) || emptyData(key);
  render();
  load();
}

// ============================================================ Cálculos
function stats() {
  const d = S.data || emptyData(S.month);
  const umbral = d.umbral || 0.9;
  const cats = d.categories || [];
  const incomeSet = new Set(cats.filter(c => c.tipo === 'Ingreso').map(c => norm(c.name)));
  const expenseCats = cats.filter(c => c.tipo !== 'Ingreso');
  const known = new Set(expenseCats.map(c => norm(c.name)));
  const txs = (d.transactions || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
  const spent = {}, count = {};
  let gastos = 0, ingresos = 0;
  for (const t of txs) {
    const k = norm(t.categoria);
    if (incomeSet.has(k)) { ingresos += -t.valor; continue; }
    gastos += t.valor;
    spent[k] = (spent[k] || 0) + t.valor;
    count[k] = (count[k] || 0) + 1;
  }
  const rows = expenseCats.map(c => {
    const s = spent[norm(c.name)] || 0;
    const p = c.budget > 0 ? s / c.budget : (s > 0 ? Infinity : NaN);
    return { name: c.name, budget: c.budget, spent: s, n: count[norm(c.name)] || 0, p, status: c.budget > 0 ? statusOf(p, umbral) : 'none' };
  });
  // categorías que llegan del Sheet pero no están en Presupuesto
  Object.keys(spent).filter(k => !known.has(k)).forEach(k => {
    const t = txs.find(x => norm(x.categoria) === k);
    rows.push({ name: t ? t.categoria : k, budget: 0, spent: spent[k], n: count[k], p: Infinity, status: 'none', unknown: true });
  });
  const budgetTotal = expenseCats.reduce((s, c) => s + (c.budget || 0), 0);
  const meta = cats.filter(c => c.tipo === 'Ingreso').reduce((s, c) => s + (c.budget || 0), 0);
  const alerts = rows.filter(r => r.budget > 0 && STATUS_RANK[r.status] > 0)
    .sort((a, b) => (STATUS_RANK[b.status] - STATUS_RANK[a.status]) || (b.p - a.p));
  return { d, umbral, cats, expenseCats, incomeSet, txs, rows, gastos, ingresos, budgetTotal, meta, alerts };
}

// ============================================================ Render general
function render() {
  if (!S.api) return renderOnboarding();
  renderHeader();
  renderNav();
  const st = stats();
  const main = $('#main');
  const views = { cats: viewCats, overview: viewOverview, tx: viewTx, budget: viewBudget };
  main.innerHTML = (views[S.tab] || viewCats)(st);
  main.dataset.tab = S.tab;
  bindMain(st);
  requestAnimationFrame(updateMini);
}

function updateMini() {
  const mini = $('#mini-bar');
  if (mini) mini.classList.toggle('show', !!S.api && window.scrollY > ($('#header').offsetHeight - 40));
}

function renderHeader() {
  const h = $('#header');
  if (!S.api) { h.innerHTML = ''; return; }
  const st = stats();
  const disponible = st.budgetTotal - st.gastos;
  const used = st.budgetTotal > 0 ? st.gastos / st.budgetTotal : 0;
  const pend = Queue.size();
  const syncCls = S.loading ? 'spin' : (!navigator.onLine || S.error ? 'off' : (pend ? 'pend' : 'ok'));
  const syncTitle = S.loading ? 'Sincronizando…' : (!navigator.onLine ? 'Sin conexión' : (S.error ? S.error : (pend ? `${pend} pendiente(s)` : 'Sincronizado')));
  const isCurrent = S.month === currentMonthKey();
  const mb = $('#mini-bar');
  if (mb) mb.innerHTML = `<span>${esc(monthName(S.month))}</span><span>Disponible <b class="${disponible < 0 ? 'neg' : ''}">${money(disponible)}</b></span>`;
  h.innerHTML = `
    <div class="top-row">
      <button class="icon-btn" data-act="prev" aria-label="Mes anterior">‹</button>
      <button class="month-pill" data-act="today" title="Ir al mes actual">${esc(monthName(S.month))}${isCurrent ? '' : ' <span class="dot-small">•</span>'}</button>
      <button class="icon-btn" data-act="next" aria-label="Mes siguiente">›</button>
      <span class="spacer"></span>
      ${S.settings.demo ? '<span class="chip-demo">DEMO</span>' : ''}
      <button class="icon-btn sync ${syncCls}" data-act="refresh" aria-label="${esc(syncTitle)}" title="${esc(syncTitle)}">
        <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 4a8 8 0 0 1 7.75 6h-2.1A6 6 0 0 0 6.3 8.3L9 11H3V5l1.9 1.9A8 8 0 0 1 12 4m0 16a8 8 0 0 1-7.75-6h2.1a6 6 0 0 0 11.35 1.7L15 13h6v6l-1.9-1.9A8 8 0 0 1 12 20"/></svg>
        ${pend ? `<span class="badge">${pend}</span>` : ''}
      </button>
      <button class="icon-btn" data-act="settings" aria-label="Ajustes">
        <svg viewBox="0 0 24 24" width="21" height="21"><path fill="currentColor" d="M12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7m7.43-2.53c.04-.32.07-.64.07-.97s-.03-.66-.07-1l2.11-1.63a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.58-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.49.49 0 0 0 .12.64L4.57 11c-.04.34-.07.67-.07 1s.03.65.07.97l-2.11 1.66a.49.49 0 0 0-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1.01c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.58 1.69-.98l2.49 1.01c.22.08.49 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64z"/></svg>
      </button>
    </div>
    <div class="balance">
      <span class="lbl">Disponible del mes</span>
      <strong class="${disponible < 0 ? 'neg' : ''}">${money(disponible)}</strong>
      <div class="meter" aria-hidden="true"><i style="width:${Math.min(100, used * 100)}%" class="${statusOf(used, st.umbral)}"></i><b style="left:${monthProgress(S.month) * 100}%"></b></div>
      <span class="sub">${pct(used)} de ${money(st.budgetTotal)} · mes al ${pct(monthProgress(S.month))}</span>
    </div>
    <div class="trio">
      <button data-act="tab" data-tab="tx" data-filter="gasto"><span>Gastos</span><b class="red">${money(st.gastos)}</b></button>
      <button data-act="tab" data-tab="overview"><span>Saldo</span><b class="${st.ingresos - st.gastos < 0 ? 'red' : ''}">${money(st.ingresos - st.gastos)}</b></button>
      <button data-act="tab" data-tab="tx" data-filter="ingreso"><span>Ingresos</span><b class="green">${money(st.ingresos)}</b></button>
    </div>`;
}

function renderNav() {
  const st = stats();
  const items = [
    ['cats', 'Categorías', '<path d="M12 2a10 10 0 1 0 10 10h-10z" opacity=".55"/><path d="M14 0v10h10A10 10 0 0 0 14 0" transform="translate(-1 1) scale(.92)"/>'],
    ['overview', 'Resumen', '<rect x="3" y="12" width="4" height="9" rx="1.5"/><rect x="10" y="6" width="4" height="15" rx="1.5"/><rect x="17" y="9" width="4" height="12" rx="1.5"/>'],
    ['tx', 'Movimientos', '<rect x="3" y="4" width="18" height="3" rx="1.5"/><rect x="3" y="10.5" width="18" height="3" rx="1.5"/><rect x="3" y="17" width="12" height="3" rx="1.5"/>'],
    ['budget', 'Presupuesto', '<path d="M12 4a10 10 0 0 0-10 10c0 2.2.7 4.2 1.9 5.8l1.6-1.2A8 8 0 1 1 20 14c0 1.8-.6 3.4-1.5 4.6l1.6 1.2A10 10 0 0 0 12 4m3.5 5.1-4.9 4.3a1.8 1.8 0 1 0 2.5 2.5z"/>'],
  ];
  $('#nav').innerHTML = items.map(([id, label, path]) => `
    <button class="nav-btn ${S.tab === id ? 'active' : ''}" data-act="tab" data-tab="${id}" aria-label="${label}">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">${path}</svg>
      <span>${label}</span>
      ${id === 'budget' && st.alerts.length ? `<i class="nav-dot ${st.alerts[0].status}"></i>` : ''}
    </button>`).join('');
}

// ============================================================ Vistas
function viewCats(st) {
  const rows = st.rows.filter(r => !r.unknown);
  const withSpend = st.rows.filter(r => r.spent > 0).sort((a, b) => b.spent - a.spent);
  const top = withSpend.slice(0, 6);
  const rest = withSpend.slice(6).reduce((s, r) => s + r.spent, 0);
  const segs = top.map(r => ({ value: r.spent, color: catColor(r.name), label: r.name }));
  if (rest > 0) segs.push({ value: rest, color: '#B8B5C8', label: 'Otras' });
  const totalPos = withSpend.reduce((s, r) => s + r.spent, 0);
  const center = `<span class="dc-lbl">Gastado</span><strong>${money(st.gastos)}</strong><span class="dc-sub">${st.budgetTotal ? pct(st.gastos / st.budgetTotal) + ' del presupuesto' : ''}</span>`;
  const legend = segs.length ? segs.map(s => `
      <li><i style="background:${s.color}"></i><span>${esc(shortCat(s.label))}</span><b>${pct(s.value / totalPos)}</b></li>`).join('')
    : '<li class="muted">Aún no hay gastos este mes</li>';
  const sorted = rows.slice().sort((a, b) => (b.spent - a.spent) || (b.budget - a.budget));
  return `
    <section class="card chart-card">
      ${donut(segs, { size: 188, thickness: 26, center })}
      <ul class="legend">${legend}</ul>
    </section>
    <p class="hint">Toca una categoría para registrar un gasto</p>
    <section class="cat-grid">
      ${sorted.map(r => {
        const color = catColor(r.name);
        const p = r.budget > 0 ? r.spent / r.budget : 0;
        const ringColor = { over: 'var(--red)', full: 'var(--orange)', warn: 'var(--amber)' }[r.status] || color;
        return `<button class="cat-cell" data-act="quick-add" data-cat="${esc(r.name)}">
          <span class="cat-bubble" style="--c:${color}">${r.budget > 0 ? ring(p, ringColor) : ''}<span class="emo">${catIcon(r.name)}</span></span>
          <span class="cat-name">${esc(shortCat(r.name))}</span>
          <span class="cat-amt ${r.status}">${money(r.spent)}</span>
        </button>`;
      }).join('')}
    </section>`;
}

function viewOverview(st) {
  const key = S.month;
  const n = daysInMonth(key);
  const today = S.month === currentMonthKey() ? Number(todayISO().slice(8)) : (S.month < currentMonthKey() ? n : 0);
  const daily = Array(n).fill(0);
  for (const t of st.txs) {
    if (st.incomeSet.has(norm(t.categoria))) continue;
    const dd = Number(t.fecha.slice(8));
    if (dd >= 1 && dd <= n) daily[dd - 1] += t.valor;
  }
  let acc = 0;
  const cumulative = daily.map((v, i) => { acc += v; return i < today ? acc : null; });
  const dayBars = daily.map((v, i) => ({ label: String(i + 1), value: Math.max(0, v), color: i + 1 === today ? 'var(--primary)' : 'var(--primary-soft)' }));
  const byCat = st.rows.filter(r => r.spent !== 0).sort((a, b) => b.spent - a.spent);
  const maxCat = Math.max(1, ...byCat.map(r => r.spent));
  const pace = st.budgetTotal * (today / n);
  const year = (S.data?.year || []).filter(m => m.key.slice(0, 4) === S.month.slice(0, 4) || m.key >= shiftMonth(S.month, -11));
  const yearBars = year.slice(-12).map(m => ({
    label: MESES[Number(m.key.slice(5)) - 1].slice(0, 3), value: m.gastado,
    color: m.key === S.month ? 'var(--primary)' : (m.gastado > st.budgetTotal && st.budgetTotal ? 'var(--red-soft)' : 'var(--primary-soft)'),
  }));
  const avg = year.length ? year.reduce((s, m) => s + m.gastado, 0) / year.filter(m => m.gastado > 0).length || 0 : 0;
  const avgDay = today ? st.gastos / today : 0;
  const proj = avgDay * n;
  return `
    <section class="kpis">
      <div class="kpi"><span>Promedio diario</span><b>${money(avgDay)}</b></div>
      <div class="kpi"><span>Proyección al cierre</span><b class="${proj > st.budgetTotal && st.budgetTotal ? 'red' : ''}">${money(proj)}</b></div>
      <div class="kpi"><span>Movimientos</span><b>${st.txs.length}</b></div>
    </section>
    <section class="card">
      <h3>Ritmo de gasto <small>${today ? `acumulado vs ritmo ideal (${money(pace, { compact: true })} a hoy)` : ''}</small></h3>
      ${paceChart(cumulative, st.budgetTotal || Math.max(...cumulative.filter(v => v != null), 1))}
    </section>
    <section class="card">
      <h3>Gasto por día</h3>
      ${bars(dayBars, { height: 150, labelEvery: n > 20 ? 5 : 1 })}
    </section>
    <section class="card">
      <h3>Por categoría</h3>
      <ul class="cat-bars">
        ${byCat.length ? byCat.map(r => `
          <li data-act="filter-cat" data-cat="${esc(r.name)}">
            <span class="ic" style="--c:${catColor(r.name)}">${catIcon(r.name)}</span>
            <div class="cb-body">
              <div class="cb-top"><span>${esc(shortCat(r.name))} <small>(${r.n})</small></span><b>${money(r.spent)}</b></div>
              <div class="bar"><i style="width:${Math.max(2, (r.spent / maxCat) * 100)}%;background:${catColor(r.name)}"></i></div>
            </div>
          </li>`).join('') : '<li class="empty">Sin gastos este mes</li>'}
      </ul>
    </section>
    <section class="card">
      <h3>Gasto por mes <small>promedio ${money(avg, { compact: true })}</small></h3>
      ${yearBars.length ? bars(yearBars, { height: 170, refLine: st.budgetTotal || null, refLabel: 'Presupuesto', showValues: true }) : '<p class="muted">Sin datos todavía</p>'}
    </section>`;
}

function viewTx(st) {
  const q = norm(S.search);
  let txs = st.txs.filter(t => {
    const inc = st.incomeSet.has(norm(t.categoria));
    if (S.txFilter === 'gasto' && inc) return false;
    if (S.txFilter === 'ingreso' && !inc) return false;
    if (S.txFilter.startsWith('cat:') && norm(t.categoria) !== norm(S.txFilter.slice(4))) return false;
    if (q && !norm([t.comercio, t.categoria, t.producto, t.observaciones].join(' ')).includes(q)) return false;
    return true;
  });
  const groups = {};
  for (const t of txs) (groups[t.fecha] = groups[t.fecha] || []).push(t);
  const days = Object.keys(groups).sort((a, b) => b.localeCompare(a));
  const chips = [['all', 'Todos'], ['gasto', 'Gastos'], ['ingreso', 'Ingresos']];
  const catChip = S.txFilter.startsWith('cat:') ? `<button class="chip active" data-act="txf" data-f="all">${esc(shortCat(S.txFilter.slice(4)))} ✕</button>` : '';
  return `
    <div class="search-row">
      <input type="search" id="search" placeholder="Buscar comercio, categoría, nota…" value="${esc(S.search)}" autocomplete="off">
    </div>
    <div class="chips">${chips.map(([f, l]) => `<button class="chip ${S.txFilter === f ? 'active' : ''}" data-act="txf" data-f="${f}">${l}</button>`).join('')}${catChip}</div>
    ${days.length ? days.map(day => {
      const list = groups[day];
      const tot = list.reduce((s, t) => s + (st.incomeSet.has(norm(t.categoria)) ? 0 : t.valor), 0);
      const d = parseISO(day);
      return `<section class="day">
        <header><span class="dnum">${d.getDate()}</span><span class="dname">${dayLabel(day)}<small>${MESES[d.getMonth()].toLowerCase()} ${d.getFullYear()}</small></span><b>${tot ? money(-tot) : ''}</b></header>
        ${list.map(t => txRow(t, st)).join('')}
      </section>`;
    }).join('') : `<div class="empty-state"><div class="big">🧾</div><p>${q || S.txFilter !== 'all' ? 'Nada coincide con el filtro' : 'Aún no hay movimientos en ' + esc(monthName(S.month))}</p><button class="btn" data-act="add">Registrar el primero</button></div>`}`;
}

function txRow(t, st) {
  const inc = st.incomeSet.has(norm(t.categoria));
  const cls = inc || t.valor < 0 ? 'green' : 'red';
  const amount = inc ? money(-t.valor, { signed: true }) : money(-t.valor, { signed: true });
  const sub = [t.comercio, t.producto].filter(Boolean).join(' · ');
  return `<button class="tx" data-act="edit" data-id="${esc(t.id)}">
    <span class="ic" style="--c:${catColor(t.categoria)}">${catIcon(t.categoria)}</span>
    <span class="tx-body"><b>${esc(shortCat(t.categoria))}</b><small>${esc(sub) || '&nbsp;'}</small></span>
    <span class="tx-amt ${cls}">${amount}${String(t.id).startsWith('tmp-') ? '<i class="pending" title="Pendiente de enviar">⏳</i>' : ''}</span>
  </button>`;
}

function viewBudget(st) {
  const withBudget = st.rows.filter(r => r.budget > 0).sort((a, b) => b.p - a.p);
  const noBudget = st.rows.filter(r => !(r.budget > 0) && r.spent !== 0);
  const zeroUnused = st.rows.filter(r => !(r.budget > 0) && r.spent === 0);
  const used = st.budgetTotal ? st.gastos / st.budgetTotal : 0;
  const prog = monthProgress(S.month);
  const incomes = st.cats.filter(c => c.tipo === 'Ingreso');
  const segs = [['budget', 'Con presupuesto'], ['none', 'Sin presupuesto'], ['income', 'Ingresos']];
  let list = '';
  if (S.budgetSeg === 'budget') {
    list = withBudget.map(r => budgetRow(r, st)).join('') || '<p class="muted pad">No hay categorías con presupuesto.</p>';
  } else if (S.budgetSeg === 'none') {
    list = (noBudget.map(r => budgetRow(r, st)).join('') || '<p class="muted pad">Ningún gasto fuera del presupuesto 🎉</p>') +
      (zeroUnused.length ? `<div class="mini-grid">${zeroUnused.map(r => `<button class="mini" data-act="quick-add" data-cat="${esc(r.name)}"><span class="ic sm" style="--c:${catColor(r.name)}">${catIcon(r.name)}</span>${esc(shortCat(r.name))}</button>`).join('')}</div>` : '');
  } else {
    list = incomes.map(c => {
      const got = st.txs.filter(t => norm(t.categoria) === norm(c.name)).reduce((s, t) => s - t.valor, 0);
      const p = c.budget > 0 ? got / c.budget : NaN;
      return `<div class="brow" data-act="filter-cat" data-cat="${esc(c.name)}">
        <span class="ic" style="--c:${catColor(c.name)}">${catIcon(c.name)}</span>
        <div class="b-body">
          <div class="b-top"><b>${esc(c.name)}</b><span class="green">${money(got)}</span></div>
          ${c.budget > 0 ? `<div class="bar"><i class="ok" style="width:${Math.min(100, p * 100)}%"></i></div>
          <div class="b-sub"><span>Meta ${money(c.budget)}</span><span>${got >= c.budget ? 'Meta cumplida 🎉' : 'Faltan ' + money(c.budget - got)}</span></div>` : '<div class="b-sub"><span>Sin meta definida</span></div>'}
        </div>
      </div>`;
    }).join('');
  }
  const alertText = a => ({
    over: ['🔴', `superó el presupuesto`, 'Excedido por ' + money(a.spent - a.budget)],
    full: ['🟠', `llegó al 100%`, 'Sin saldo disponible'],
    warn: ['🟡', `va en ${pct(a.p)}`, 'Quedan ' + money(a.budget - a.spent)],
  }[a.status]);
  const alertBox = st.alerts.length ? `
    <section class="card alerts">
      <h3>Alertas <small>${st.alerts.length} categoría(s) desde ${pct(st.umbral)}</small></h3>
      ${st.alerts.map(a => { const [ico, txt, sub] = alertText(a); return `<div class="alert ${a.status}" data-act="filter-cat" data-cat="${esc(a.name)}">
        <span class="a-ico">${ico}</span>
        <p><b>${esc(shortCat(a.name))}</b> ${txt}<small>${sub}</small></p>
        <span class="pill ${a.status}">${pct(a.p)}</span>
      </div>`; }).join('')}
    </section>` : '';
  return `
    ${alertBox}
    <section class="card total-budget">
      <div class="tb-top"><span>Presupuesto de gastos</span><b class="${statusOf(used, st.umbral)}">${pct(used)}</b></div>
      <div class="bar big"><i class="${statusOf(used, st.umbral)}" style="width:${Math.min(100, used * 100)}%"></i><b class="pace" style="left:${prog * 100}%" title="Mes transcurrido"></b></div>
      <div class="tb-grid">
        <div><span>Gastado</span><b>${money(st.gastos)}</b></div>
        <div><span>Presupuesto</span><b>${money(st.budgetTotal)}</b></div>
        <div><span>${st.budgetTotal - st.gastos >= 0 ? 'Disponible' : 'Excedido'}</span><b class="${st.budgetTotal - st.gastos < 0 ? 'red' : 'green'}">${money(Math.abs(st.budgetTotal - st.gastos))}</b></div>
      </div>
      <p class="muted small">La marca vertical indica cuánto del mes ha pasado (${pct(prog)}). Si la barra la supera, vas gastando más rápido de lo planeado.</p>
    </section>
    <div class="seg">${segs.map(([k, l]) => `<button class="${S.budgetSeg === k ? 'active' : ''}" data-act="bseg" data-k="${k}">${l}</button>`).join('')}</div>
    <section class="card list">${list}</section>
    ${S.data?.budgetSyncedAt ? `<p class="muted small center">Presupuesto 2027 sincronizado: ${esc(S.data.budgetSyncedAt)}</p>` : ''}`;
}

function budgetRow(r, st) {
  const p = r.budget > 0 ? r.spent / r.budget : NaN;
  const cls = r.budget > 0 ? r.status : 'none';
  return `<div class="brow" data-act="filter-cat" data-cat="${esc(r.name)}">
    <span class="ic" style="--c:${catColor(r.name)}">${catIcon(r.name)}</span>
    <div class="b-body">
      <div class="b-top"><b>${esc(shortCat(r.name))}${r.unknown ? ' <small class="muted">(no está en Presupuesto)</small>' : ''}</b>
        ${r.budget > 0 ? `<span class="pill ${cls}">${pct(p)}</span>` : ''}</div>
      ${r.budget > 0 ? `<div class="bar"><i class="${cls}" style="width:${Math.min(100, p * 100)}%"></i></div>` : ''}
      <div class="b-sub"><span>${money(r.spent)}${r.budget > 0 ? ' de ' + money(r.budget) : ''}</span>
        <span class="${r.status === 'over' ? 'red' : ''}">${r.budget > 0 ? (r.status === 'over' ? 'Excedido ' + money(r.spent - r.budget) : r.status === 'full' ? 'Al límite' : 'Quedan ' + money(r.budget - r.spent)) : 'Sin presupuesto'}</span></div>
    </div>
  </div>`;
}

// ============================================================ Onboarding
function renderOnboarding() {
  $('#header').innerHTML = '';
  $('#nav').innerHTML = '';
  $('#fab').hidden = true;
  $('#main').innerHTML = `
    <section class="onboard">
      <div class="logo">💸</div>
      <h1>Finanzas</h1>
      <p>Registra gastos e ingresos en segundos y mira cómo vas frente a tu presupuesto. Todo queda guardado en tu Google Sheet.</p>
      <button class="btn primary" data-act="settings">Conectar mi Google Sheet</button>
      <button class="btn ghost" data-act="demo">Probar en modo demo</button>
      <p class="muted small">La forma fácil: en el Google Sheet (computador) abre el menú <b>💰 Finanzas → 📱 Conectar iPhone</b> y escanea el código con la cámara del iPhone.</p>
    </section>`;
}

// ============================================================ Hoja de movimiento (agregar / editar)
function openTxSheet({ tx = null, categoria = '', tipo = '' } = {}) {
  const st = stats();
  const editing = !!tx;
  let mode = tipo || 'gasto';
  if (tx) mode = st.incomeSet.has(norm(tx.categoria)) ? 'ingreso' : (tx.valor < 0 ? 'devolucion' : 'gasto');
  else if (categoria && st.incomeSet.has(norm(categoria))) mode = 'ingreso';
  const form = {
    monto: tx ? String(Math.abs(tx.valor)) : '',
    categoria: tx ? tx.categoria : categoria,
    comercio: tx?.comercio || '', producto: tx?.producto || '', observaciones: tx?.observaciones || '',
    fecha: tx?.fecha || defaultDate(),
  };
  const hist = merchantHistory();
  const merchants = Object.entries(hist).sort((a, b) => b[1].n - a[1].n).slice(0, 200).map(([k]) => k);
  // frecuencia de categorías para ordenar
  const freq = {};
  Object.values(hist).forEach(h => { freq[norm(h.categoria)] = (freq[norm(h.categoria)] || 0) + h.n; });

  const root = openRoot(`
    <div class="backdrop" data-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${editing ? 'Editar' : 'Nuevo'} movimiento">
      <div class="grab"></div>
      <div class="sheet-head">
        <button class="link" data-close>Cancelar</button>
        <b>${editing ? 'Editar movimiento' : 'Nuevo movimiento'}</b>
        ${editing ? '<button class="link red" data-act="del">Eliminar</button>' : '<span class="w60"></span>'}
      </div>
      <div class="seg mode">
        <button data-mode="gasto">Gasto</button><button data-mode="ingreso">Ingreso</button><button data-mode="devolucion">Devolución</button>
      </div>
      <label class="amount">
        <span class="cur">$</span>
        <input id="f-monto" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="${esc(groupDigits(form.monto))}" aria-label="Valor">
      </label>
      <div class="quick-amts"></div>
      <div class="cat-pick" id="f-cats" role="listbox" aria-label="Categoría"></div>
      <div class="fields">
        <label><span>Comercio</span><input id="f-comercio" list="dl-merchants" value="${esc(form.comercio)}" placeholder="¿Dónde?" autocomplete="off" enterkeyhint="next"></label>
        <label><span>Producto</span><input id="f-producto" value="${esc(form.producto)}" placeholder="¿Qué compraste?" autocomplete="off" enterkeyhint="next"></label>
        <label class="date-row"><span>Fecha</span>
          <span class="date-chips"><button type="button" data-d="0">Hoy</button><button type="button" data-d="-1">Ayer</button></span>
          <input id="f-fecha" type="date" value="${esc(form.fecha)}">
        </label>
        <label><span>Observaciones</span><textarea id="f-obs" rows="2" placeholder="Opcional: medio de pago, factura, nota…">${esc(form.observaciones)}</textarea></label>
      </div>
      <datalist id="dl-merchants">${merchants.map(m => `<option value="${esc(m)}">`).join('')}</datalist>
      <div class="sheet-foot"><button class="btn primary block" id="f-save">Guardar</button></div>
    </div>`);

  const sheet = $('.sheet', root);
  const montoEl = $('#f-monto', sheet);
  const setMode = m => {
    mode = m;
    sheet.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
    const cats = (m === 'ingreso' ? st.cats.filter(c => c.tipo === 'Ingreso') : st.cats.filter(c => c.tipo !== 'Ingreso'))
      .slice().sort((a, b) => (freq[norm(b.name)] || 0) - (freq[norm(a.name)] || 0));
    if (!cats.some(c => norm(c.name) === norm(form.categoria))) form.categoria = m === 'ingreso' && cats[0] ? cats[0].name : (cats.some(c => norm(c.name) === norm(categoria)) ? categoria : '');
    $('#f-cats', sheet).innerHTML = cats.map(c => `
      <button type="button" class="cp ${norm(c.name) === norm(form.categoria) ? 'active' : ''}" data-cat="${esc(c.name)}" style="--c:${catColor(c.name)}" role="option">
        <span class="emo">${catIcon(c.name)}</span><span>${esc(shortCat(c.name))}</span>
      </button>`).join('');
    $('#f-save', sheet).textContent = editing ? 'Guardar cambios' : ({ gasto: 'Guardar gasto', ingreso: 'Guardar ingreso', devolucion: 'Guardar devolución' }[m]);
    $('#f-save', sheet).className = 'btn block ' + (m === 'gasto' ? 'primary' : 'success');
    $('.quick-amts', sheet).innerHTML = (m === 'ingreso' ? [] : [10000, 20000, 50000, 100000]).map(v => `<button type="button" data-q="${v}">+${money(v, { compact: true })}</button>`).join('');
  };
  setMode(mode);

  sheet.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.mode) setMode(t.dataset.mode);
    else if (t.dataset.cat !== undefined && t.classList.contains('cp')) {
      form.categoria = t.dataset.cat;
      sheet.querySelectorAll('.cp').forEach(b => b.classList.toggle('active', b === t));
    } else if (t.dataset.q) {
      montoEl.value = groupDigits(String(Number(digitsOnly(montoEl.value) || 0) + Number(t.dataset.q)));
      montoEl.dispatchEvent(new Event('input'));
    } else if (t.dataset.d !== undefined) {
      $('#f-fecha', sheet).value = todayISO(Number(t.dataset.d));
    } else if (t.dataset.act === 'del') {
      if (confirm('¿Eliminar este movimiento? También se borra del Google Sheet.')) { closeSheet(); deleteTx(tx); }
    }
  });
  const fitAmount = () => { montoEl.style.width = `${Math.max(1, montoEl.value.length) * 0.62 + 0.3}em`; };
  montoEl.addEventListener('input', () => {
    const pos = montoEl.value.length - montoEl.selectionStart;
    montoEl.value = groupDigits(montoEl.value);
    const p = Math.max(0, montoEl.value.length - pos);
    montoEl.setSelectionRange(p, p);
    fitAmount();
  });
  fitAmount();
  // Sugerir categoría según el comercio
  $('#f-comercio', sheet).addEventListener('change', e => {
    const h = hist[e.target.value.trim()];
    if (h && mode !== 'ingreso' && !st.incomeSet.has(norm(h.categoria))) {
      form.categoria = h.categoria;
      setMode(mode);
    }
  });
  sheet.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheet));
  root.querySelector('.backdrop').addEventListener('click', closeSheet);
  $('#f-save', sheet).addEventListener('click', () => {
    const monto = Number(digitsOnly(montoEl.value));
    if (!monto) { shake(montoEl.closest('.amount')); montoEl.focus(); return; }
    if (!form.categoria) { shake($('#f-cats', sheet)); toast('Elige una categoría', 'error'); return; }
    const payload = {
      tipo: mode, monto, categoria: form.categoria,
      comercio: $('#f-comercio', sheet).value.trim(), producto: $('#f-producto', sheet).value.trim(),
      observaciones: $('#f-obs', sheet).value.trim(), fecha: $('#f-fecha', sheet).value || todayISO(),
    };
    closeSheet();
    if (editing) updateTx(tx, payload); else addTx(payload);
  });
  if (!editing) setTimeout(() => montoEl.focus(), 60);
}

function defaultDate() {
  // si se está viendo otro mes, proponer una fecha de ese mes
  const cur = currentMonthKey();
  if (S.month === cur) return todayISO();
  return S.month < cur ? `${S.month}-${String(daysInMonth(S.month)).padStart(2, '0')}` : `${S.month}-01`;
}

// Cada apertura de hoja/diálogo incrementa sheetSeq; un cierre pendiente solo limpia
// si no se abrió otra cosa mientras tanto (p. ej. la alerta tras guardar).
let sheetSeq = 0;
function openRoot(html) {
  sheetSeq++;
  const root = $('#sheet-root');
  root.innerHTML = html;
  root.hidden = false;
  root.classList.remove('open');
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
  return root;
}

function closeSheet() {
  const root = $('#sheet-root');
  const seq = sheetSeq;
  root.classList.remove('open');
  setTimeout(() => { if (seq === sheetSeq) { root.hidden = true; root.innerHTML = ''; } }, 220);
}

function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

// ============================================================ Operaciones
function signed(p) {
  return (p.tipo === 'ingreso' || p.tipo === 'devolucion') ? -Math.abs(p.monto) : Math.abs(p.monto);
}

function toTx(id, p) {
  return { id, fecha: p.fecha, valor: signed(p), comercio: p.comercio, categoria: p.categoria, producto: p.producto, observaciones: p.observaciones };
}

function snapshotStatus(categoria) {
  const r = stats().rows.find(x => norm(x.name) === norm(categoria));
  return r ? r.status : 'none';
}

async function addTx(p) {
  const before = snapshotStatus(p.categoria);
  const tempId = 'tmp-' + Date.now().toString(36);
  const sameMonth = p.fecha.slice(0, 7) === S.month;
  if (sameMonth) {
    S.data.transactions.push(toTx(tempId, p));
    writeCache(S.month, S.data);
    render();
  }
  learnMerchants([toTx(tempId, p)]);
  try {
    if (!navigator.onLine) { const e = new Error('offline'); e.offline = true; throw e; }
    const r = await S.api.add(p);
    if (sameMonth) {
      const i = S.data.transactions.findIndex(t => t.id === tempId);
      if (i >= 0) S.data.transactions[i] = r.tx;
      writeCache(S.month, S.data);
    }
    toast(`${p.tipo === 'ingreso' ? 'Ingreso' : p.tipo === 'devolucion' ? 'Devolución' : 'Gasto'} guardado ✓${sameMonth ? '' : ' en ' + monthName(p.fecha.slice(0, 7))}`);
    scheduleRefresh();
  } catch (err) {
    if (err.offline) {
      Queue.push({ op: 'add', tempId, tx: p });
      toast('Sin conexión: se guardó en el teléfono y se enviará luego', 'warn');
    } else {
      if (sameMonth) S.data.transactions = S.data.transactions.filter(t => t.id !== tempId);
      toast('No se guardó: ' + err.message, 'error');
    }
  }
  render();
  if (sameMonth && p.tipo === 'gasto') checkCrossing(p.categoria, before);
}

async function updateTx(tx, p) {
  const before = snapshotStatus(p.categoria);
  const newTx = toTx(tx.id, p);
  const idx = S.data.transactions.findIndex(t => t.id === tx.id);
  const old = S.data.transactions[idx];
  if (idx >= 0) {
    if (p.fecha.slice(0, 7) === S.month) S.data.transactions[idx] = newTx;
    else S.data.transactions.splice(idx, 1);
    writeCache(S.month, S.data);
    render();
  }
  if (String(tx.id).startsWith('tmp-')) { Queue.patchAdd(tx.id, p); toast('Cambios guardados (pendiente de envío)', 'warn'); return; }
  try {
    if (!navigator.onLine) { const e = new Error('offline'); e.offline = true; throw e; }
    await S.api.update(Object.assign({ id: tx.id }, p), S.month);
    toast('Cambios guardados ✓');
    scheduleRefresh();
  } catch (err) {
    if (err.offline) {
      Queue.push({ op: 'update', tx: Object.assign({ id: tx.id }, p), month: S.month });
      toast('Sin conexión: el cambio se enviará luego', 'warn');
    } else {
      if (idx >= 0 && old) { S.data.transactions[idx] = old; render(); }
      toast('No se guardó: ' + err.message, 'error');
    }
  }
  if (p.tipo === 'gasto') checkCrossing(p.categoria, before);
}

async function deleteTx(tx) {
  const idx = S.data.transactions.findIndex(t => t.id === tx.id);
  if (idx < 0) return;
  const [removed] = S.data.transactions.splice(idx, 1);
  writeCache(S.month, S.data);
  render();
  if (String(tx.id).startsWith('tmp-')) { Queue.dropAdd(tx.id); toast('Movimiento eliminado'); return; }
  try {
    if (!navigator.onLine) { const e = new Error('offline'); e.offline = true; throw e; }
    await S.api.remove(tx.id, S.month);
    toast('Movimiento eliminado');
    scheduleRefresh();
  } catch (err) {
    if (err.offline) {
      Queue.push({ op: 'delete', id: tx.id, month: S.month });
      toast('Sin conexión: se eliminará al reconectar', 'warn');
    } else {
      S.data.transactions.splice(idx, 0, removed);
      render();
      toast('No se eliminó: ' + err.message, 'error');
    }
  }
}

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => load({ silent: true }), 1500);
}

// ============================================================ Alertas
function checkCrossing(categoria, before) {
  const st = stats();
  const r = st.rows.find(x => norm(x.name) === norm(categoria));
  if (!r || !(r.budget > 0)) return;
  if (STATUS_RANK[r.status] > STATUS_RANK[before]) showBudgetAlert(r);
}

function showBudgetAlert(r) {
  const over = r.status === 'over';
  const name = shortCat(r.name);
  const title = { over: `🔴 ${name}: presupuesto excedido`, full: `🟠 ${name} llegó al 100%`, warn: `🟡 ${name} está llegando al límite` }[r.status];
  const body = `Llevas ${money(r.spent)} de ${money(r.budget)} (${pct(r.p)}). ` + ({
    over: `Te pasaste por ${money(r.spent - r.budget)}.`,
    full: 'Ya no queda saldo en esta categoría este mes.',
    warn: `Te quedan ${money(r.budget - r.spent)}.`,
  }[r.status]);
  const root = openRoot(`<div class="backdrop" data-close></div>
    <div class="dialog ${r.status}" role="alertdialog" aria-modal="true">
      <div class="dlg-icon">${over ? '🚨' : r.status === 'full' ? '🛑' : '⚠️'}</div>
      <h3>${esc(title.replace(/^\S+ /, ''))}</h3>
      <p>${esc(body)}</p>
      <div class="bar big"><i class="${r.status}" style="width:${Math.min(100, r.p * 100)}%"></i></div>
      <button class="btn primary block" data-close>Entendido</button>
      <button class="btn ghost block" data-act="see-budget">Ver presupuesto</button>
    </div>`);
  root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheet));
  root.querySelector('[data-act="see-budget"]').addEventListener('click', () => { closeSheet(); setTab('budget'); });
  notify(title, body);
}

async function notify(title, body) {
  if (!S.settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg) reg.showNotification(title, { body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'budget-' + title });
    else new Notification(title, { body });
  } catch { /* ignorar */ }
}

// ============================================================ Ajustes
function openSettings() {
  const s = S.settings;
  const notifSupported = 'Notification' in window;
  const root = openRoot(`
    <div class="backdrop" data-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Ajustes">
      <div class="grab"></div>
      <div class="sheet-head"><button class="link" data-close>Cerrar</button><b>Ajustes</b><span class="w60"></span></div>
      <div class="fields">
        <h4>Conexión con Google Sheets</h4>
        <p class="muted small">Lo más fácil: en el Sheet abre <b>💰 Finanzas → 📱 Conectar iPhone</b> y escanea el QR. O pega aquí la URL y el token:</p>
        <label><span>URL de la app web (Apps Script)</span><input id="s-url" type="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(s.apiUrl)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label><span>Token</span><input id="s-token" type="password" placeholder="Token que muestra la función configurar" value="${esc(s.token)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <div class="row-btns">
          <button class="btn primary" id="s-save">Guardar y conectar</button>
          <button class="btn ghost" id="s-test">Probar</button>
        </div>
        <p class="muted small" id="s-msg"></p>

        <h4>Alertas</h4>
        <label class="switch"><input type="checkbox" id="s-notify" ${s.notify ? 'checked' : ''} ${notifSupported ? '' : 'disabled'}>
          <span>Notificaciones en el iPhone al llegar al límite${notifSupported ? '' : ' <small>(instala la app en la pantalla de inicio para activarlas)</small>'}</span></label>
        <p class="muted small">Además de la alerta dentro de la app, Apps Script te envía un correo cuando una categoría llega al umbral (${pct(S.data?.umbral || 0.9)}) y al 100%. El umbral se cambia en la pestaña Config del Sheet.</p>

        <h4>Modo demo</h4>
        <label class="switch"><input type="checkbox" id="s-demo" ${s.demo ? 'checked' : ''}><span>Usar datos de ejemplo (no toca tu Sheet)</span></label>
        ${s.demo ? '<button class="btn ghost" id="s-reset">Reiniciar datos demo</button>' : ''}

        <h4>Más</h4>
        ${S.data?.sheetUrl ? `<a class="btn ghost block" href="${esc(S.data.sheetUrl)}" target="_blank" rel="noopener">Abrir Google Sheet ↗</a>` : ''}
        <details class="howto"><summary>Instalar en el iPhone</summary>
          <ol><li>Abre esta página en <b>Safari</b>.</li><li>Toca <b>Compartir</b> (cuadro con flecha).</li><li>Elige <b>Agregar a pantalla de inicio</b>.</li><li>Abre “Finanzas” desde el ícono: se ve como una app, a pantalla completa.</li></ol>
        </details>
        <p class="muted small center">Finanzas v${APP_VERSION}${S.data?.version ? ' · API v' + esc(S.data.version) : ''}</p>
      </div>
    </div>`);
  const msg = $('#s-msg', root);
  root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheet));
  const read = () => ({ apiUrl: $('#s-url', root).value.trim(), token: $('#s-token', root).value.trim() });
  $('#s-test', root).addEventListener('click', async () => {
    const { apiUrl, token } = read();
    if (!apiUrl || !token) { msg.textContent = 'Escribe la URL y el token.'; return; }
    msg.textContent = 'Probando…';
    try {
      const r = await new RemoteApi(apiUrl, token).ping();
      msg.innerHTML = `✅ Conectado${r.nombre ? ' · ' + esc(r.nombre) : ''} (API v${esc(r.version)})`;
    } catch (err) { msg.textContent = '❌ ' + err.message; }
  });
  $('#s-save', root).addEventListener('click', async () => {
    const { apiUrl, token } = read();
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(apiUrl)) { msg.textContent = 'La URL debe empezar por https://script.google.com/'; return; }
    if (!token) { msg.textContent = 'Falta el token.'; return; }
    S.settings = Object.assign({}, S.settings, { apiUrl, token, demo: false });
    saveSettings(S.settings);
    closeSheet();
    restart();
  });
  $('#s-demo', root).addEventListener('change', e => {
    S.settings.demo = e.target.checked;
    saveSettings(S.settings);
    closeSheet();
    restart();
  });
  $('#s-reset', root)?.addEventListener('click', () => { new DemoApi().reset(); closeSheet(); restart(); });
  $('#s-notify', root).addEventListener('change', async e => {
    if (e.target.checked) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { e.target.checked = false; toast('Permiso de notificaciones denegado', 'error'); return; }
    }
    S.settings.notify = e.target.checked;
    saveSettings(S.settings);
    if (e.target.checked) notify('Notificaciones activadas', 'Te avisaré cuando una categoría llegue al límite.');
  });
}

function restart() {
  S.api = makeApi();
  S.data = null;
  S.error = '';
  for (const k of Object.keys(localStorage)) if (k.startsWith('fin.cache.')) localStorage.removeItem(k);
  $('#fab').hidden = !S.api;
  if (!S.api) { renderOnboarding(); return; }
  S.data = emptyData(S.month);
  render();
  load();
}

// ============================================================ Eventos
function setTab(tab) {
  S.tab = tab;
  localStorage.setItem('fin.tab', tab);
  render();
  window.scrollTo({ top: 0 });
}

function bindStatic() {
  document.body.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.closest('.sheet') || el.closest('.dialog')) return;
    const act = el.dataset.act;
    if (act === 'prev') goMonth(shiftMonth(S.month, -1));
    else if (act === 'next') goMonth(shiftMonth(S.month, 1));
    else if (act === 'today') { if (S.month !== currentMonthKey()) goMonth(currentMonthKey()); }
    else if (act === 'refresh') { load(); flushQueue(); }
    else if (act === 'settings') openSettings();
    else if (act === 'demo') { S.settings.demo = true; saveSettings(S.settings); restart(); }
    else if (act === 'tab') {
      if (el.dataset.filter) S.txFilter = el.dataset.filter;
      setTab(el.dataset.tab);
    } else if (act === 'add') openTxSheet();
    else if (act === 'quick-add') openTxSheet({ categoria: el.dataset.cat });
    else if (act === 'edit') {
      const tx = S.data.transactions.find(t => String(t.id) === el.dataset.id);
      if (tx) openTxSheet({ tx });
    } else if (act === 'filter-cat') { S.txFilter = 'cat:' + el.dataset.cat; S.search = ''; setTab('tx'); }
    else if (act === 'txf') { S.txFilter = el.dataset.f; render(); }
    else if (act === 'bseg') { S.budgetSeg = el.dataset.k; render(); }
  });
  $('#fab').addEventListener('click', () => openTxSheet());
  let mini = $('#mini-bar');
  if (!mini) { // por si el HTML en caché es de una versión anterior
    mini = document.createElement('div');
    mini.id = 'mini-bar';
    mini.className = 'mini-bar';
    document.body.prepend(mini);
  }
  window.addEventListener('scroll', updateMini, { passive: true });
  mini.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('online', () => { S.online = true; flushQueue(); load({ silent: true }); });
  window.addEventListener('offline', () => { S.online = false; renderHeader(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.api) { flushQueue(); load({ silent: true }); }
  });
}

function bindMain() {
  const search = $('#search');
  if (search) {
    search.addEventListener('input', e => {
      S.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const s2 = $('#search');
      s2.focus();
      s2.setSelectionRange(pos, pos);
    });
  }
  $('#fab').hidden = false;
}

// ============================================================ Toast
let toastTimer;
function toast(msg, kind = 'ok', ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
}

init();
