// Small SVG charts. series: [{name, color, values}], labels: x labels, fmt: value formatter.
window.JobCharts = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };
  const niceMax = m => { if (m <= 5) return Math.max(1, Math.ceil(m)); const p = 10 ** Math.floor(Math.log10(m)); for (const s of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (m <= s * p) return s * p; };
  function legend(id, series) {
    const box = document.getElementById(id); box.replaceChildren();
    for (const s of series) { const d = document.createElement('span'), i = document.createElement('i'); i.style.background = s.color; if (s.cls) i.className = s.cls; d.append(i, s.name); box.append(d); }
  }
  function draw(id, { type, labels, series, fmt = String, selected = -1, onPick, max, back, row, tip }) {
    const box = document.getElementById(id); box.replaceChildren();
    if (!labels.length) { box.textContent = 'Nothing to show for this selection.'; return; }
    const W = Math.max(280, box.clientWidth || 600), W2 = (W - 58) / labels.length >= 26, B = (back && W2 ? 46 : 28) + (row ? 24 : 0), H = 212 + B, L = 40, R = 18, T = type === 'bar' ? 20 : 12, iw = W - L - R, ih = H - T - B, step = iw / labels.length;
    const tops = type === 'bar' ? labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0)) : series.flatMap(s => s.values.filter(v => v != null));
    const top = niceMax(max || Math.max(0, ...tops)), y = v => T + ih - ih * v / top, x = i => L + step * (i + .5);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': [...(back ? [back] : []), ...series, ...(row ? [row] : [])].map(s => s.name).join(', ') + ' by ' + labels[0] + ' to ' + labels[labels.length - 1] });
    svg.style.height = H + 'px';
    for (const f of top % 2 ? [0, 1] : [0, .5, 1]) { svg.append(el('line', { class: 'grid', x1: L, x2: W - R, y1: y(top * f), y2: y(top * f) }), el('text', { x: L - 6, y: y(top * f) + 4, 'text-anchor': 'end' }, fmt(top * f))); }
    if (series.some(s => s.part)) {   // stripes mark the part of a bar that belongs to series.part
      const pt = el('pattern', { id: id + '-stripes', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }); pt.append(el('rect', { width: 2.5, height: 6, fill: '#fff', 'fill-opacity': .5 }));
      const defs = el('defs', {}); defs.append(pt); svg.append(defs);
    }
    const wide = step >= 26;
    if (back) {   // soft line behind the bars, on its own scale, with its numbers under the labels
      const m = Math.max(1, ...back.values) * 1.05, yb = v => T + ih - ih * v / m, n = labels.length; let d = 'M' + x(0) + ' ' + yb(back.values[0]);
      for (let i = 1; i < n; i++) { const q = (x(i - 1) + x(i)) / 2; d += 'C' + [q, yb(back.values[i - 1]), q, yb(back.values[i]), x(i), yb(back.values[i])].join(' '); }
      if (n > 1) svg.append(el('path', { d: d + 'L' + x(n - 1) + ' ' + y(0) + 'L' + x(0) + ' ' + y(0) + 'Z', fill: back.color, 'fill-opacity': .22 }), el('path', { d, fill: 'none', stroke: back.color, 'stroke-width': 2 }));
      if (wide) { back.values.forEach((v, i) => svg.append(el('circle', { cx: x(i), cy: yb(v), r: 2.5, fill: back.color }), el('text', { class: 'soft', x: x(i), y: H - 8, 'text-anchor': 'middle' }, fmt(v)))); svg.append(el('text', { class: 'soft', x: L - 6, y: H - 8, 'text-anchor': 'end' }, 'Sent')); }
    }
    const every = Math.ceil(labels.length / Math.max(2, Math.floor(iw / 62)));
    labels.forEach((l, i) => { if ((labels.length - 1 - i) % every === 0) svg.append(el('text', { x: x(i), y: H - B + 20, 'text-anchor': 'middle' }, l)); });
    if (row) row.values.forEach((v, i) => {   // one number per label in a small pill, a dot when there is no room
      if (!v) return; const w = Math.min(28, step - 2), cy = H - 12;
      if (w < 14) return svg.append(el('circle', { cx: x(i), cy, r: 3, fill: row.color }));
      svg.append(el('rect', { x: x(i) - w / 2, y: cy - 9, width: w, height: 18, rx: 9, fill: row.color }), el('text', { class: 'pillnum', x: x(i), y: cy + 4, 'text-anchor': 'middle' }, fmt(v)));
    });
    if (selected >= 0) svg.append(el('rect', { x: L + step * selected, y: T, width: step, height: ih, fill: 'var(--sel)' }));
    if (type === 'bar') labels.forEach((_, i) => { let base = 0; for (const s of series) { const v = s.values[i] || 0; if (!v) continue; const h = Math.max(1, ih * v / top - (base ? 1.5 : 0)); svg.append(el('rect', { x: x(i) - Math.min(18, step * .36), width: Math.min(36, step * .72), y: y(base + v), height: h, rx: 3, fill: s.color }));
      const c = s.part ? s.part[i] : 0;
      if (c) {   // the marked part sits on top of its own segment, with both numbers inside when there is room
        const w = Math.min(36, step * .72), y0 = y(base + v), ch = h * c / v, say = (n, top, room) => room >= 15 && w >= 22 && svg.append(el('text', { class: 'inbar', x: x(i), y: top + room / 2 + 4, 'text-anchor': 'middle', stroke: s.color }, fmt(n)));
        svg.append(el('rect', { x: x(i) - w / 2, width: w, y: y0, height: ch, rx: 3, fill: `url(#${id}-stripes)` })); if (c < v) svg.append(el('line', { x1: x(i) - w / 2, x2: x(i) + w / 2, y1: y0 + ch, y2: y0 + ch, stroke: '#fff', 'stroke-width': 1 }));
        say(c, y0, ch); if (c < v) say(v - c, y0 + ch, h - ch);
      }
      base += v; }  if (base && step >= 26) svg.append(el('text', { class: 'sum', x: x(i), y: y(base) - 5, 'text-anchor': 'middle' }, fmt(base))); });
    else for (const s of series) { let d = '', on = false; s.values.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + x(i) + ' ' + y(v); on = true; }); svg.append(el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })); s.values.forEach((v, i) => v != null && svg.append(el('circle', { cx: x(i), cy: y(v), r: 4, fill: s.color }))); }
    labels.forEach((l, i) => {
      const hit = el('rect', { class: 'hit', x: L + step * i, y: T, width: step, height: ih + B });
      hit.onpointerenter = () => { box.querySelector('.tip')?.remove(); const t = document.createElement('div'); t.className = 'tip'; t.textContent = l + '\n' + (tip ? tip(i) : [...(back ? [back] : []), ...series, ...(row ? [row] : [])].map(s => s.name + ': ' + (s.values[i] == null ? '—' : s.tips ? s.tips[i] : fmt(s.values[i]) + (s.part && s.part[i] ? ' (' + fmt(s.values[i] - s.part[i]) + ' you, ' + fmt(s.part[i]) + ' Claude)' : ''))).join('\n')); box.append(t); const px = x(i) / W * box.clientWidth; t.style.left = Math.max(0, Math.min(px - t.offsetWidth / 2, box.clientWidth - t.offsetWidth)) + 'px'; t.style.top = '0'; };
      hit.onpointerleave = () => box.querySelector('.tip')?.remove();
      if (onPick) { hit.style.cursor = 'pointer'; hit.onclick = () => onPick(i); }
      svg.append(hit);
    });
    box.append(svg);
  }
  return { draw, legend };
})();
