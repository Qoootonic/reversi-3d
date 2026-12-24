const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs, parent, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  parent?.append(e);
  return e;
};

/** 優勢が入れ替わり、その後も3手以上（または最後まで）続いた手を「逆転」とする。1石未満の揺れは無視 */
export function findReversals(values) {
  const out = [];
  let lead = 0;
  values.forEach((v, ply) => {
    const s = v >= 1 ? 1 : v <= -1 ? -1 : 0;
    if (!s || s === lead) return;
    if (!values.slice(ply, ply + 4).every((x) => x * s > 0)) return;
    if (lead) out.push({ ply, to: s });
    lead = s;
  });
  return out;
}

export const leadText = (v) => {
  const n = Math.abs(v);
  if (n < 0.5) return 'ほぼ互角';
  return `${v > 0 ? '黒' : '白'} +${Number.isInteger(v) ? n : n.toFixed(1)}石`;
};

/**
 * 形勢の移り変わり。上が黒の優勢、下が白の優勢。
 * values[i] = i手目を打ったあとの、黒から見た石差の予想
 */
export function drawGraph(root, values, total, labels) {
  root.querySelector('svg')?.remove();
  root.querySelector('.tip')?.remove();
  root.querySelector('details')?.remove();
  const svg = el('svg', { role: 'img', 'aria-label': '形勢の移り変わり' });
  root.prepend(svg);
  const W = svg.clientWidth || 600;
  const H = svg.clientHeight || 200;
  const m = { l: 62, r: 14, t: 24, b: 22 };
  const peak = Math.max(8, ...values.map(Math.abs));
  const top = [8, 16, 32, 64].find((v) => v >= peak) ?? 64;
  const x = (i) => m.l + ((W - m.l - m.r) * i) / Math.max(1, total);
  const y = (v) => m.t + ((H - m.t - m.b) * (top - v)) / (2 * top);
  const id = `g${Math.random().toString(36).slice(2)}`;
  const defs = el('defs', {}, svg);
  el('rect', { x: 0, y: 0, width: W, height: y(0) }, el('clipPath', { id: `${id}u` }, defs));
  el('rect', { x: 0, y: y(0), width: W, height: H }, el('clipPath', { id: `${id}d` }, defs));

  for (const v of [top, top / 2, -top / 2, -top]) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: '#dcb56f', 'stroke-opacity': 0.12 }, svg);
  }
  el('text', { x: m.l - 8, y: y(top) + 4, 'text-anchor': 'end' }, svg, `黒 +${top}`);
  el('text', { x: m.l - 8, y: y(0) + 4, 'text-anchor': 'end' }, svg, '互角');
  el('text', { x: m.l - 8, y: y(-top) + 4, 'text-anchor': 'end' }, svg, `白 +${top}`);
  for (let i = 0; i <= total; i += total > 30 ? 10 : 5) {
    el('text', { x: x(i), y: H - 4, 'text-anchor': 'middle' }, svg, i ? `${i}手` : '開始');
  }

  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = `${line}L${x(values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  el('path', { d: area, fill: '#000', 'fill-opacity': 0.72, 'clip-path': `url(#${id}u)` }, svg);
  el('path', { d: area, fill: '#f0e4cb', 'fill-opacity': 0.78, 'clip-path': `url(#${id}d)` }, svg);
  el('line', { x1: m.l, x2: W - m.r, y1: y(0), y2: y(0), stroke: '#b9a88d', 'stroke-opacity': 0.7 }, svg);
  el('path', { d: line, fill: 'none', stroke: '#dcb56f', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);

  const rev = findReversals(values);
  let lastX = -1e9;
  rev.forEach(({ ply, to }, i) => {
    el('line', { x1: x(ply), x2: x(ply), y1: m.t - 4, y2: H - m.b, stroke: '#ff8a5c', 'stroke-width': 1.5, 'stroke-dasharray': '3 3' }, svg);
    el('circle', { cx: x(ply), cy: y(values[ply]), r: 5, fill: '#ff8a5c', stroke: '#150d09', 'stroke-width': 2 }, svg);
    const text = `${ply}手目 ${to > 0 ? '黒' : '白'}が逆転`;
    const w = 108;
    // 重なるときは最後の逆転を優先して書く
    const next = rev[i + 1];
    if (next && x(next.ply) - x(ply) < w) return;
    if (x(ply) - lastX < w) return;
    lastX = x(ply);
    const px = Math.min(W - m.r - w / 2, Math.max(m.l + w / 2, x(ply)));
    el('text', { x: px, y: 13, 'text-anchor': 'middle', class: 'mark' }, svg, text);
  });

  const hair = el('line', { y1: m.t, y2: H - m.b, stroke: '#f0e6d4', 'stroke-opacity': 0.6, visibility: 'hidden' }, svg);
  const dot = el('circle', { r: 4.5, fill: '#dcb56f', stroke: '#150d09', 'stroke-width': 2, visibility: 'hidden' }, svg);
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  root.append(tip);
  const move = (e) => {
    const r = svg.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - m.l) / (W - m.l - m.r)) * total);
    if (i < 0 || i >= values.length) return leave();
    for (const [k, v] of [['x1', x(i)], ['x2', x(i)], ['visibility', 'visible']]) hair.setAttribute(k, v);
    dot.setAttribute('cx', x(i));
    dot.setAttribute('cy', y(values[i]));
    dot.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.textContent = `${i ? `${i}手目 ${labels[i - 1]}` : '開始'}　${leadText(values[i])}`;
    tip.style.left = `${Math.min(W - 80, Math.max(80, x(i)))}px`;
  };
  const leave = () => {
    hair.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', leave);

  if (values.length > total) {
    const d = document.createElement('details');
    d.innerHTML = '<summary>数値で見る</summary><table><thead><tr><th>手</th><th>マス</th><th>形勢</th></tr></thead><tbody></tbody></table>';
    d.querySelector('tbody').innerHTML = values.map((v, i) => `<tr><td>${i}</td><td>${i ? labels[i - 1] : '—'}</td><td>${leadText(v)}</td></tr>`).join('');
    root.append(d);
  }
}
