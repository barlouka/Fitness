// Petit graphique en courbe (SVG), sans dépendance, avec info-bulle au toucher/survol.
const W = 340, H = 180, PAD = { l: 40, r: 12, t: 14, b: 26 };

const fmtDate = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const fmtNum = v => (Math.round(v * 10) / 10).toLocaleString('fr-FR');

function niceTicks(min, max, count = 4) {
  if (min === max) { min = min - 1; max = max + 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

/**
 * points: [{t: timestamp, v: number}]
 * opts: { unit: 'kg', zero: bool, yMin, yMax }
 */
export function lineChart(container, points, opts = {}) {
  container.innerHTML = '';
  if (!points.length) {
    container.innerHTML = '<p class="muted small">Pas encore de données.</p>';
    return;
  }
  const unit = opts.unit ? ' ' + opts.unit : '';
  const vs = points.map(p => p.v);
  let lo = opts.yMin ?? (opts.zero ? 0 : Math.min(...vs));
  let hi = opts.yMax ?? Math.max(...vs);
  const ticks = niceTicks(lo, hi);
  lo = ticks[0]; hi = ticks[ticks.length - 1];

  const n = points.length;
  const x = i => n === 1 ? (PAD.l + (W - PAD.r)) / 2 : PAD.l + (i / (n - 1)) * (W - PAD.l - PAD.r);
  const y = v => PAD.t + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.t - PAD.b);

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', opts.label || 'Graphique');

  let g = '';
  for (const t of ticks) {
    g += `<line class="grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(t)}" y2="${y(t)}"/>`;
    g += `<text class="axis" x="${PAD.l - 6}" y="${y(t) + 4}" text-anchor="end">${fmtNum(t)}</text>`;
  }
  g += `<text class="axis" x="${x(0)}" y="${H - 6}" text-anchor="${n === 1 ? 'middle' : 'start'}">${fmtDate(points[0].t)}</text>`;
  if (n > 1) g += `<text class="axis" x="${x(n - 1)}" y="${H - 6}" text-anchor="end">${fmtDate(points[n - 1].t)}</text>`;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  if (n > 1) g += `<path class="line" d="${d}"/>`;
  points.forEach((p, i) => { g += `<circle class="dot" cx="${x(i)}" cy="${y(p.v)}" r="4"/>`; });
  // dernière valeur en étiquette directe
  const last = points[n - 1];
  g += `<text class="lastlabel" x="${Math.min(x(n - 1), W - PAD.r)}" y="${y(last.v) - 9}" text-anchor="end">${fmtNum(last.v)}${unit}</text>`;
  g += `<line class="cross" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/>`;
  g += `<circle class="hover" r="6" visibility="hidden"/>`;
  svg.innerHTML = g;

  const wrap = document.createElement('div');
  wrap.className = 'chart-wrap';
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  wrap.append(svg, tip);
  container.append(wrap);

  const cross = svg.querySelector('.cross');
  const hov = svg.querySelector('.hover');
  function show(evt) {
    const rect = svg.getBoundingClientRect();
    const px = ((evt.clientX - rect.left) / rect.width) * W;
    let best = 0, bd = Infinity;
    points.forEach((p, i) => { const dd = Math.abs(x(i) - px); if (dd < bd) { bd = dd; best = i; } });
    const p = points[best];
    cross.setAttribute('x1', x(best)); cross.setAttribute('x2', x(best));
    cross.setAttribute('visibility', 'visible');
    hov.setAttribute('cx', x(best)); hov.setAttribute('cy', y(p.v));
    hov.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<strong>${fmtNum(p.v)}${unit}</strong><br>${new Date(p.t).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`;
    const left = (x(best) / W) * rect.width;
    tip.style.left = Math.max(4, Math.min(rect.width - tip.offsetWidth - 4, left - tip.offsetWidth / 2)) + 'px';
  }
  function hide() { cross.setAttribute('visibility', 'hidden'); hov.setAttribute('visibility', 'hidden'); tip.hidden = true; }
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', hide);
}
