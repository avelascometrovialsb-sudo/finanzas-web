// Gráficas SVG livianas (sin dependencias)
import { esc, money } from './format.js';

/**
 * Dona. segments: [{value, color, label}]
 */
export function donut(segments, { size = 220, thickness = 30, center = '' } = {}) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  let offset = 0;
  const gap = segments.length > 1 ? 2 : 0;
  const arcs = total > 0 ? segments.filter(s => s.value > 0).map(s => {
    const len = (s.value / total) * c;
    const dash = Math.max(0, len - gap);
    const el = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${s.color}" stroke-width="${thickness}"
      stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-offset}" stroke-linecap="butt">
      <title>${esc(s.label)}: ${money(s.value)}</title></circle>`;
    offset += len;
    return el;
  }).join('') : '';
  return `<div class="donut" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Gráfica de dona">
      <g transform="rotate(-90 ${size / 2} ${size / 2})">
        <circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--track)" stroke-width="${thickness}"/>
        ${arcs}
      </g>
    </svg>
    <div class="donut-center">${center}</div>
  </div>`;
}

/**
 * Barras verticales. items: [{label, value, color, muted}]
 * opts.refLine: valor para línea punteada de referencia
 */
export function bars(items, { height = 170, refLine = null, refLabel = '', showValues = false, labelEvery = 1 } = {}) {
  const w = 340;
  const padL = 4, padR = 4, padT = 14, padB = 22;
  const max = Math.max(1, refLine || 0, ...items.map(i => i.value)) * 1.08;
  const n = Math.max(1, items.length);
  const slot = (w - padL - padR) / n;
  const bw = Math.min(28, slot * 0.62);
  const ih = height - padT - padB;
  const y = v => padT + ih - (Math.max(0, v) / max) * ih;
  const rects = items.map((it, i) => {
    const x = padL + i * slot + (slot - bw) / 2;
    const top = y(it.value);
    const h = Math.max(it.value > 0 ? 2 : 0, padT + ih - top);
    const lbl = (i % labelEvery === 0) ? `<text x="${x + bw / 2}" y="${height - 6}" text-anchor="middle" class="axis">${esc(it.label)}</text>` : '';
    const val = showValues && it.value > 0 ? `<text x="${x + bw / 2}" y="${top - 4}" text-anchor="middle" class="axis val">${esc(money(it.value, { compact: true }))}</text>` : '';
    return `<rect x="${x}" y="${padT + ih - h}" width="${bw}" height="${h}" rx="${Math.min(6, bw / 3)}" fill="${it.color || 'var(--primary)'}" opacity="${it.muted ? 0.35 : 1}">
      <title>${esc(it.label)}: ${money(it.value)}</title></rect>${lbl}${val}`;
  }).join('');
  const ref = refLine ? `<line x1="${padL}" x2="${w - padR}" y1="${y(refLine)}" y2="${y(refLine)}" class="ref"/>
      <text x="${w - padR}" y="${y(refLine) - 4}" text-anchor="end" class="axis ref-t">${esc(refLabel)}</text>` : '';
  return `<svg class="bars" viewBox="0 0 ${w} ${height}" preserveAspectRatio="none" width="100%" height="${height}" role="img" aria-label="Gráfica de barras">
    <line x1="${padL}" x2="${w - padR}" y1="${padT + ih}" y2="${padT + ih}" class="base"/>
    ${rects}${ref}
  </svg>`;
}

/**
 * Línea acumulada vs ritmo ideal. points: valores acumulados por día (null = futuro)
 */
export function paceChart(points, budget, { height = 150 } = {}) {
  const w = 340, padL = 4, padR = 4, padT = 12, padB = 20;
  const n = points.length;
  const max = Math.max(1, budget, ...points.filter(v => v != null)) * 1.08;
  const ih = height - padT - padB;
  const X = i => padL + (i / Math.max(1, n - 1)) * (w - padL - padR);
  const Y = v => padT + ih - (v / max) * ih;
  const real = points.map((v, i) => v == null ? null : `${X(i)},${Y(v)}`).filter(Boolean);
  const area = real.length ? `M${X(0)},${Y(0)} L${real.join(' L')} L${X(real.length - 1)},${padT + ih} L${X(0)},${padT + ih} Z` : '';
  const last = points.filter(v => v != null).length - 1;
  const lastV = last >= 0 ? points[last] : 0;
  const over = lastV > budget * ((last + 1) / n);
  const color = over ? 'var(--red)' : 'var(--primary)';
  return `<svg class="bars" viewBox="0 0 ${w} ${height}" preserveAspectRatio="none" width="100%" height="${height}" role="img" aria-label="Ritmo de gasto">
    <line x1="${X(0)}" y1="${Y(0)}" x2="${X(n - 1)}" y2="${Y(budget)}" class="ref"/>
    <line x1="${padL}" x2="${w - padR}" y1="${padT + ih}" y2="${padT + ih}" class="base"/>
    ${area ? `<path d="${area}" fill="${color}" opacity=".12"/>` : ''}
    ${real.length > 1 ? `<polyline points="${real.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
    ${last >= 0 ? `<circle cx="${X(last)}" cy="${Y(lastV)}" r="4.5" fill="${color}"/>` : ''}
    <text x="${padL}" y="${height - 5}" class="axis">1</text>
    <text x="${w - padR}" y="${height - 5}" text-anchor="end" class="axis">${n}</text>
  </svg>`;
}

/** Anillo pequeño de progreso alrededor del ícono de categoría */
export function ring(p, color, size = 58, stroke = 4) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, p || 0));
  return `<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--track)" stroke-width="${stroke}"/>
    <circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${color}" stroke-width="${stroke}"
      stroke-dasharray="${c * v} ${c}" stroke-linecap="round" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}
