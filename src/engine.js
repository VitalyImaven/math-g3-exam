/* Grade 3 exam practice: the question engine.
   No DOM here. A question is plain data plus SVG / HTML strings, so this file runs in the page and in tools/check.mjs alike.
   Every question is made by code, so each round is different. */
const Engine = (() => {
  'use strict';

  /* ------------------------------------------------------------------ random */
  let rnd = Math.random;
  function setSeed(seed) {
    if (seed == null) { rnd = Math.random; return; }
    let s = (seed >>> 0) || 0x9e3779b9;
    rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = a => a[ri(0, a.length - 1)];
  const chance = p => rnd() < p;
  const shuffle = a => { const o = a.slice(); for (let i = o.length - 1; i > 0; i--) { const j = ri(0, i); [o[i], o[j]] = [o[j], o[i]]; } return o; };
  const weighted = list => { let x = rnd() * list.reduce((n, p) => n + p[0], 0); for (const p of list) { x -= p[0]; if (x < 0) return p[1]; } return list[list.length - 1][1]; };

  /* ------------------------------------------------------------------ text */
  const f = n => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  const esc = s => String(s).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  /** Maths is always written left to right, also inside a Hebrew sentence. */
  const plainLen = s => String(s).replace(/<[^>]+>/g, '').length;
  const M = s => `<bdi class="m${plainLen(s) > 18 ? ' wrap' : ''}">${s}</bdi>`; // a long expression may break at its spaces
  const BOX = '<i class="box"></i>';   // the unknown
  const CIRC = '<i class="circ"></i>'; // a missing sign
  const YES_NO = ['כן', 'לא'];
  const TRUE_FALSE = ['נכון', 'לא נכון'];
  const LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳'];
  const mopts = list => list.map(s => ({ v: String(s), html: M(esc(s)) }));
  const steps = lines => `<ul class="steps">${lines.map(l => `<li>${l}</li>`).join('')}</ul>`;

  function q(o) {
    const out = Object.assign({ hint: '', solution: '' }, o);
    if (out.options) { out.kind = 'choice'; out.options = out.options.map(x => typeof x === 'object' ? x : { v: String(x), html: String(x) }); }
    else out.kind = 'num';
    out.answer = String(out.answer);
    return out;
  }
  const calc = (expr, answer, hint, solution, prompt) => q({ prompt: prompt || 'חשבו:', expr: `${expr} = ?`, answer, hint, solution });

  /* ------------------------------------------------------------------ drawing */
  const C = { violet: '#6c4fe0', mint: '#19b8a2', sun: '#ffc93c', coral: '#ff7a59', sky: '#3fa9f5', pink: '#ff6fa5', ink: '#2c2a4a', grid: '#e3e0f5' };
  const SERIES = [C.violet, C.mint, C.sun, C.pink, C.sky];
  const rad = d => d * Math.PI / 180;
  const n1 = x => +x.toFixed(1);
  const rot = (p, d) => { const a = rad(d), c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
  const turn = (pts, d, flip) => pts.map(p => rot(flip ? [-p[0], p[1]] : p, d));
  const unit = (from, to) => { const dx = to[0] - from[0], dy = to[1] - from[1], d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; };
  const P = pts => pts.map(p => `${n1(p[0])},${n1(p[1])}`).join(' ');
  /** What the last drawn angle or triangle looked like, so a demonstration can show the very same picture. */
  const KEEP = {};
  const svg = (W, H, body, label, cls) => `<svg class="${cls || 'pic'}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${body}</svg>`;

  function fit(pts, W, H, pad) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
    const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = (H - (y1 - y0) * k) / 2 - y0 * k;
    return pts.map(p => [n1(p[0] * k + ox), n1(p[1] * k + oy)]);
  }
  /** The angle at `cur` between the two sides that meet there, in degrees (0 to 180). */
  function cornerAngle(prev, cur, next) {
    const ax = prev[0] - cur[0], ay = prev[1] - cur[1], bx = next[0] - cur[0], by = next[1] - cur[1];
    const c = (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
    return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
  }
  /** The small square that marks a right angle. */
  function squareMark(v, u1, u2, s) {
    const a = [v[0] + u1[0] * s, v[1] + u1[1] * s], b = [a[0] + u2[0] * s, a[1] + u2[1] * s], c = [v[0] + u2[0] * s, v[1] + u2[1] * s];
    return `<path d="M${n1(a[0])} ${n1(a[1])} L${n1(b[0])} ${n1(b[1])} L${n1(c[0])} ${n1(c[1])}" fill="none" stroke="${C.ink}" stroke-width="2.4" stroke-linejoin="round"/>`;
  }

  /** o.paper (1 or 2) lays a sheet of paper with its corner on the vertex, along that arm; o.room keeps space for the sheet in every frame;
      o.fixed puts the vertex at a given point instead of centring the picture. */
  function angleSvg(deg, o = {}) {
    const W = o.W || 180, H = o.H || 150, r0 = o.rot != null ? o.rot : ri(0, 359), L1 = o.len1 || 66, L2 = o.len2 || 66;
    KEEP.deg = deg; KEEP.rot = r0;
    const t1 = rad(r0), t2 = rad(r0 + deg), u1 = [Math.cos(t1), Math.sin(t1)], u2 = [Math.cos(t2), Math.sin(t2)];
    const side = o.paper === 2 || o.room === 2 ? 2 : 1, base = side === 2 ? u2 : u1, tn = side === 2 ? t2 - Math.PI / 2 : t1 + Math.PI / 2;
    const nn = [Math.cos(tn), Math.sin(tn)], PL = Math.min(L1, L2) * .9;
    const pts = [[0, 0], [u1[0] * L1, u1[1] * L1], [u2[0] * L2, u2[1] * L2]];
    const sheet = [[0, 0], [base[0] * PL, base[1] * PL], [(base[0] + nn[0]) * PL, (base[1] + nn[1]) * PL], [nn[0] * PL, nn[1] * PL]];
    let k = 1, ox, oy;
    if (o.fixed) { ox = o.fixed[0]; oy = o.fixed[1]; }
    else {
      const all = o.paper || o.room ? pts.concat(sheet) : pts, xs = all.map(q0 => q0[0]), ys = all.map(q0 => q0[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      k = Math.min(1, (W - 16) / Math.max(1, x1 - x0), (H - 16) / Math.max(1, y1 - y0));
      ox = W / 2 - (x0 + x1) / 2 * k; oy = H / 2 - (y0 + y1) / 2 * k;
    }
    const at = q0 => [n1(q0[0] * k + ox), n1(q0[1] * k + oy)];
    const [v, a, b] = pts.map(at), r = Math.min(24, Math.min(L1, L2) * .45) * k;
    let mark;
    if (deg === 90 && o.square !== false) {
      const sq = 17 * k;
      mark = `<path d="M${v[0]} ${v[1]} L${n1(v[0] + u1[0] * sq)} ${n1(v[1] + u1[1] * sq)} L${n1(v[0] + (u1[0] + u2[0]) * sq)} ${n1(v[1] + (u1[1] + u2[1]) * sq)} L${n1(v[0] + u2[0] * sq)} ${n1(v[1] + u2[1] * sq)} Z" fill="#ffe9a8"/>` + squareMark(v, u1, u2, sq);
    } else {
      const p1 = [n1(v[0] + u1[0] * r), n1(v[1] + u1[1] * r)], p2 = [n1(v[0] + u2[0] * r), n1(v[1] + u2[1] * r)];
      mark = `<path d="M${v[0]} ${v[1]} L${p1[0]} ${p1[1]} A${n1(r)} ${n1(r)} 0 0 1 ${p2[0]} ${p2[1]} Z" fill="#ffe9a8" stroke="${C.sun}" stroke-width="2"/>`;
    }
    const paper = o.paper ? `<polygon points="${P(sheet.map(at))}" fill="#fff6d2" stroke="#dc9c00" stroke-width="2.5" stroke-dasharray="7 5" stroke-linejoin="round"/>` : '';
    const line = e => `<line x1="${v[0]}" y1="${v[1]}" x2="${e[0]}" y2="${e[1]}" stroke="${C.violet}" stroke-width="6" stroke-linecap="round"/>`;
    return svg(W, H, paper + mark + line(a) + line(b) + `<circle cx="${v[0]}" cy="${v[1]}" r="6" fill="${C.ink}"/>`, 'זווית');
  }

  function clockSvg(h) {
    const cx = 80, cy = 80; let body = `<circle cx="80" cy="80" r="76" fill="${C.violet}"/><circle cx="80" cy="80" r="68" fill="#fffdf6"/>`;
    for (let i = 1; i <= 12; i++) { const a = rad(i * 30); body += `<text x="${n1(cx + Math.sin(a) * 54)}" y="${n1(cy - Math.cos(a) * 54 + 5.5)}" text-anchor="middle" font-size="15" font-weight="700" fill="${C.ink}">${i}</text>`; }
    const ha = rad(h * 30);
    body += `<line x1="80" y1="80" x2="${n1(cx + Math.sin(ha) * 34)}" y2="${n1(cy - Math.cos(ha) * 34)}" stroke="${C.coral}" stroke-width="7" stroke-linecap="round"/>`;
    body += `<line x1="80" y1="80" x2="80" y2="30" stroke="${C.mint}" stroke-width="5" stroke-linecap="round"/><circle cx="80" cy="80" r="6" fill="${C.ink}"/>`;
    return svg(160, 160, body, `שעון מחוגים, השעה ${h}:00`, 'pic clock');
  }

  /** Corners P0, P1, P2 with |P1P2| = a, |P2P0| = b, |P0P1| = c. */
  function triPoints(a, b, c) {
    const x = (b * b + c * c - a * a) / (2 * c), y = Math.sqrt(Math.max(0, b * b - x * x));
    return [[0, 0], [c, 0], [x, -y]];
  }
  /** Angles A, B, C at the corners P0, P1, P2. */
  const triFromAngles = (A, B, Cc) => triPoints(Math.sin(rad(A)), Math.sin(rad(B)), Math.sin(rad(Cc)));

  /** o.ticks / o.labels are per side: side 0 joins P0 and P1, side 1 joins P1 and P2, side 2 joins P2 and P0. */
  function triSvg(base, o = {}) {
    const W = o.W || 220, H = o.H || 170, rot0 = o.rot != null ? o.rot : ri(0, 359), flip = o.flip != null ? o.flip : chance(.5);
    KEEP.rot = rot0; KEEP.flip = flip;
    const pts = fit(turn(base, rot0, flip), W, H, o.pad || (o.labels ? 52 : 22));
    const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3, cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
    let body = `<polygon points="${P(pts)}" fill="#dff7f1"/>`;
    if (o.wedge != null) { // one angle painted, to talk about it
      const cur = pts[o.wedge], u1 = unit(cur, pts[(o.wedge + 2) % 3]), u2 = unit(cur, pts[(o.wedge + 1) % 3]), r = 28;
      body += `<path d="M${cur[0]} ${cur[1]} L${n1(cur[0] + u1[0] * r)} ${n1(cur[1] + u1[1] * r)} A${r} ${r} 0 0 ${u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : 0} ${n1(cur[0] + u2[0] * r)} ${n1(cur[1] + u2[1] * r)} Z" fill="${C.sun}"/>`;
    }
    body += `<polygon points="${P(pts)}" fill="none" stroke="${C.violet}" stroke-width="4.5" stroke-linejoin="round"/>`;
    if (o.sideColors) for (let i = 0; i < 3; i++) if (o.sideColors[i]) { const a = pts[i], b = pts[(i + 1) % 3]; body += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${o.sideColors[i]}" stroke-width="7" stroke-linecap="round"/>`; }
    for (let i = 0; i < 3; i++) {
      const cur = pts[i], prev = pts[(i + 2) % 3], next = pts[(i + 1) % 3];
      if (o.right !== false && Math.abs(cornerAngle(prev, cur, next) - 90) < 1) body += squareMark(cur, unit(cur, prev), unit(cur, next), 14);
    }
    for (let i = 0; i < 3; i++) {
      const p = pts[i], n = pts[(i + 1) % 3], mx = (p[0] + n[0]) / 2, my = (p[1] + n[1]) / 2, u = unit(p, n), out = unit([cx, cy], [mx, my]);
      const count = o.ticks ? o.ticks[i] : 0;
      for (let k = 0; k < count; k++) {
        const off = (k - (count - 1) / 2) * 7, x = mx + u[0] * off, y = my + u[1] * off;
        body += `<line x1="${n1(x + u[1] * 8)}" y1="${n1(y - u[0] * 8)}" x2="${n1(x - u[1] * 8)}" y2="${n1(y + u[0] * 8)}" stroke="${C.ink}" stroke-width="2.6" stroke-linecap="round"/>`;
      }
      if (o.labels) body += `<text x="${n1(mx + out[0] * 36)}" y="${n1(my + out[1] * 20 + 5)}" text-anchor="middle" font-size="15" font-weight="700" fill="${C.ink}" style="direction:rtl">${o.labels[i]} ס״מ</text>`;
    }
    return svg(W, H, body, o.aria || 'משולש');
  }

  /** o.numbers numbers every corner; o.upTo numbers the first k of them and rings the last one. */
  function polySvg(src, o = {}) {
    const numbered = o.numbers || o.upTo != null;
    const W = o.W || 200, H = o.H || 150, p = fit(src, W, H, o.pad || (numbered ? 30 : 20)), n = p.length;
    const cx = p.reduce((s, v) => s + v[0], 0) / n, cy = p.reduce((s, v) => s + v[1], 0) / n;
    let under = '', over = '';
    p.forEach((cur, i) => {
      const prev = p[(i + n - 1) % n], next = p[(i + 1) % n], u1 = unit(cur, prev), u2 = unit(cur, next), isRight = Math.abs(cornerAngle(prev, cur, next) - 90) < 1;
      if (o.mark === i) {
        const r = isRight ? 17 : 22, a = [cur[0] + u1[0] * r, cur[1] + u1[1] * r], b = [cur[0] + u2[0] * r, cur[1] + u2[1] * r];
        under += isRight
          ? `<path d="M${cur[0]} ${cur[1]} L${n1(a[0])} ${n1(a[1])} L${n1(a[0] + u2[0] * r)} ${n1(a[1] + u2[1] * r)} L${n1(b[0])} ${n1(b[1])} Z" fill="${C.sun}"/>`
          : `<path d="M${cur[0]} ${cur[1]} L${n1(a[0])} ${n1(a[1])} A${r} ${r} 0 0 ${u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : 0} ${n1(b[0])} ${n1(b[1])} Z" fill="${C.sun}"/>`;
      }
      if ((o.squares || o.mark === i) && isRight) over += squareMark(cur, u1, u2, o.mark === i ? 17 : 13);
      if (o.dots) over += `<circle cx="${cur[0]}" cy="${cur[1]}" r="5.5" fill="${C.ink}"/>`;
      if (numbered && (o.upTo == null || i < o.upTo)) {
        const d = unit([cx, cy], cur), x = n1(cur[0] + d[0] * 15), y = n1(cur[1] + d[1] * 15), last = o.upTo != null && i === o.upTo - 1;
        over += `<circle cx="${x}" cy="${y}" r="${last ? 12.5 : 10.5}" fill="${last ? C.coral : C.sun}"/><text x="${x}" y="${n1(y + 4.5)}" text-anchor="middle" font-size="13" font-weight="700" fill="${last ? '#fff' : C.ink}">${i + 1}</text>`;
      }
    });
    const pp = P(p);
    return svg(W, H, `<polygon points="${pp}" fill="${o.fill || '#e3efff'}"/>${under}<polygon points="${pp}" fill="none" stroke="${C.violet}" stroke-width="4.5" stroke-linejoin="round"/>${over}`, o.aria || 'מצולע');
  }

  /** Every corner is a clear corner and every side is long enough to be counted by a child. */
  function polygonOk(pts) {
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i + n - 1) % n], cur = pts[i], next = pts[(i + 1) % n], ang = cornerAngle(prev, cur, next);
      if (ang > 150 || ang < 32) return false;
      if (Math.hypot(next[0] - cur[0], next[1] - cur[1]) < 30) return false;
    }
    return true;
  }
  function regularPolygon(n, start = -90) { return Array.from({ length: n }, (_, i) => { const a = rad(start + i * 360 / n); return [Math.cos(a) * 70, Math.sin(a) * 62]; }); }
  function randomPolygon(n) {
    for (let t = 0; t < 300; t++) {
      const start = rnd() * 360, pts = [];
      for (let i = 0; i < n; i++) {
        const a = rad(start + (i + (rnd() - .5) * .55) * 360 / n), r = ri(58, 100) / 100;
        pts.push([Math.cos(a) * r * 78, Math.sin(a) * r * 64]);
      }
      if (polygonOk(pts)) return pts;
    }
    return regularPolygon(n, ri(0, 359));
  }
  const NOT_POLY = {
    circle: ['<circle cx="100" cy="75" r="56" fill="#e3efff" stroke="#6c4fe0" stroke-width="4.5"/>', 'לעיגול אין צלעות ישרות ואין קודקודים.'],
    oval: ['<ellipse cx="100" cy="75" rx="74" ry="44" fill="#e3efff" stroke="#6c4fe0" stroke-width="4.5"/>', 'לצורה הזו אין צלעות ישרות ואין קודקודים — הקו שלה עקום.'],
    arch: ['<path d="M42 128 L42 70 Q100 -6 158 70 L158 128 Z" fill="#e3efff" stroke="#6c4fe0" stroke-width="4.5" stroke-linejoin="round"/>', 'אחד הקווים של הצורה עקום, ובמצולע כל הצלעות ישרות.'],
    half: ['<path d="M28 112 A72 72 0 0 1 172 112 Z" fill="#e3efff" stroke="#6c4fe0" stroke-width="4.5" stroke-linejoin="round"/>', 'לצורה יש קו עקום, ובמצולע כל הצלעות ישרות.'],
    leaf: ['<path d="M100 14 Q176 75 100 136 Q24 75 100 14 Z" fill="#e3efff" stroke="#6c4fe0" stroke-width="4.5" stroke-linejoin="round"/>', 'הקווים של הצורה עקומים, ובמצולע כל הצלעות ישרות.'],
    open: ['<polyline points="34,122 58,36 104,92 142,30 168,118" fill="none" stroke="#6c4fe0" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"/>', 'הצורה פתוחה — היא לא נסגרת, ולכן היא לא מצולע.'],
    gap: ['<polyline points="50,84 50,128 150,128 150,26 50,26 50,52" fill="none" stroke="#6c4fe0" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"/>', 'הצורה לא סגורה — יש בה פתח, ולכן היא לא מצולע.'],
  };
  const notPolySvg = kind => svg(200, 150, NOT_POLY[kind][0], 'צורה');

  /** `shown` rows are drawn in colour; the rest are pale places still to be filled. */
  function dotsSvg(rows, cols, shown = rows) {
    const s = 24, W = cols * s + 10, H = rows * s + 10; let body = '';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) body += `<circle cx="${5 + s / 2 + c * s}" cy="${5 + s / 2 + r * s}" r="8.5" fill="${r < shown ? SERIES[r % SERIES.length] : '#ebe7fb'}"/>`;
    return `<svg class="pic dots" viewBox="0 0 ${W} ${H}" style="max-width:${Math.round(W * 1.25)}px" role="img" aria-label="${rows} שורות של ${cols} עיגולים">${body}</svg>`;
  }
  /** Boxes with room for `per` balls each; `shown` of them are already inside. */
  function groupsSvg(groups, per, shown = per) {
    const cols = per <= 4 ? 2 : 3, rws = Math.ceil(per / cols), bw = cols * 20 + 14, bh = rws * 20 + 14, gap = 10, W = groups * (bw + gap) - gap + 8, H = bh + 8; let body = '';
    for (let g = 0; g < groups; g++) {
      const x0 = 4 + g * (bw + gap);
      body += `<rect x="${x0}" y="4" width="${bw}" height="${bh}" rx="9" fill="#fff" stroke="${C.violet}" stroke-width="2.5"/>`;
      for (let i = 0; i < shown; i++) body += `<circle cx="${x0 + 17 + (i % cols) * 20}" cy="${21 + Math.floor(i / cols) * 20}" r="7.5" fill="${SERIES[g % SERIES.length]}"/>`;
    }
    return `<svg class="pic dots" viewBox="0 0 ${W} ${H}" style="max-width:${Math.round(W * 1.2)}px" role="img" aria-label="${groups} קופסאות, בכל קופסה ${per} כדורים">${body}</svg>`;
  }

  /** o.hl: the bars to keep in full colour; o.guides: bars whose height is led to the axis with a dashed line; o.line: a level drawn across. */
  function barsSvg(labels, values, step, o = {}) {
    const top = Math.max(step * 4, Math.ceil(Math.max(...values) / step) * step);
    const W = 340, H = 232, left = 40, plotTop = 12, plotH = H - 32 - plotTop, plotW = W - left - 8, lines = top / step;
    const y = v => n1(plotTop + plotH - v / top * plotH), slot = plotW / labels.length, bw = Math.min(46, slot * .6);
    let body = '';
    for (let i = 0; i <= lines; i++) {
      const v = i * step;
      body += `<line x1="${left}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="${i === 0 ? C.ink : C.grid}" stroke-width="${i === 0 ? 2 : 1.4}"/>`;
      body += `<text x="${left - 8}" y="${y(v) + 4.5}" text-anchor="end" font-size="13" font-weight="600" fill="${C.ink}">${v}</text>`;
    }
    labels.forEach((name, i) => {
      const mid = n1(left + slot * i + slot / 2), pale = o.hl && !o.hl.includes(i);
      body += `<rect x="${n1(mid - bw / 2)}" y="${y(values[i])}" width="${n1(bw)}" height="${n1(y(0) - y(values[i]))}" rx="5" fill="${SERIES[i % SERIES.length]}"${pale ? ' opacity=".22"' : ''}/>`;
      body += `<text x="${mid}" y="${H - 10}" text-anchor="middle" font-size="${name.length > 6 ? 12 : 14}" font-weight="700" fill="${C.ink}" style="direction:rtl"${pale ? ' opacity=".45"' : ''}>${name}</text>`;
    });
    if (o.line != null) body += `<line x1="${left}" x2="${W - 6}" y1="${y(o.line)}" y2="${y(o.line)}" stroke="${C.coral}" stroke-width="3" stroke-dasharray="8 5"/><rect x="2" y="${y(o.line) - 11}" width="34" height="22" rx="7" fill="${C.coral}"/><text x="19" y="${y(o.line) + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${o.line}</text>`;
    for (const i of o.guides || []) {
      const mid = n1(left + slot * i + slot / 2), v = values[i];
      body += `<line x1="${left}" x2="${mid}" y1="${y(v)}" y2="${y(v)}" stroke="${C.ink}" stroke-width="2" stroke-dasharray="5 4"/><rect x="2" y="${y(v) - 11}" width="34" height="22" rx="7" fill="${C.sun}"/><text x="19" y="${y(v) + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="${C.ink}">${v}</text>`;
    }
    return svg(W, H, body, `דיאגרמת עמודות. ${labels.map((l, i) => `${l}: ${values[i]}`).join(', ')}`, 'pic chart-svg');
  }
  const SYMBOL = '<svg class="sym" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="#ffc93c" stroke="#2c2a4a" stroke-width="1.6"/><circle cx="8.3" cy="9.6" r="1.5" fill="#2c2a4a"/><circle cx="15.7" cy="9.6" r="1.5" fill="#2c2a4a"/><path d="M7.3 14.2 Q12 18.6 16.7 14.2" fill="none" stroke="#2c2a4a" stroke-width="1.7" stroke-linecap="round"/></svg>';
  function pictoHtml(labels, counts, key, unitWord, hl) {
    return `<div class="picto">${labels.map((l, i) => `<div class="pg-row${hl && !hl.includes(i) ? ' dim' : hl ? ' on' : ''}"><b>${l}</b><span class="pg-syms" role="img" aria-label="${counts[i]} סמלים">${SYMBOL.repeat(counts[i])}</span></div>`).join('')}<div class="pg-key">מקרא: ${SYMBOL} = ${M(key)} ${unitWord}</div></div>`;
  }
  const tableHtml = (head, labels, values, hl) => `<table class="tbl"><thead><tr><th>${head[0]}</th><th>${head[1]}</th></tr></thead><tbody>${labels.map((l, i) => `<tr${hl ? (hl.includes(i) ? ' class="on"' : ' class="dim"') : ''}><td>${l}</td><td>${M(values[i])}</td></tr>`).join('')}</tbody></table>`;

  /** An exercise written in columns. o.result fills the answer row, o.carries is the small row above. */
  function vertHtml(a, b, op, o = {}) {
    const width = Math.max(String(a).length, String(b).length, o.result != null ? String(o.result).length : 0);
    const cells = (n, cls) => { const d = String(n).split(''); return Array.from({ length: width }, (_, i) => { const k = i - (width - d.length); return `<span class="${cls}">${k >= 0 ? d[k] : ''}</span>`; }).join(''); };
    let h = `<div class="vert" style="--cols:${width}" dir="ltr">`;
    if (o.carries && o.carries.some(Boolean)) h += '<span></span>' + Array.from({ length: width }, (_, i) => `<span class="car">${o.carries[width - 1 - i] ? '1' : ''}</span>`).join('');
    h += `<span></span>${cells(a, 'd')}<span class="sign">${op}</span>${cells(b, 'd')}<span class="rule"></span><span></span>`;
    h += o.result != null ? cells(o.result, 'd res') : '<span class="d ask">?</span>' + '<span class="d"></span>'.repeat(width - 1);
    return h + '</div>';
  }

  /* ------------------------------------------------------------------ arithmetic helpers */
  const dig = (n, i) => Math.floor(n / 10 ** i) % 10;
  const PLACE = ['אחדות', 'עשרות', 'מאות'];
  function carries(a, b) { let c = 0, n = 0; for (let i = 0; i < 3; i++) { c = dig(a, i) + dig(b, i) + c >= 10 ? 1 : 0; n += c; } return n; }
  function borrows(a, b) { let br = 0, n = 0; for (let i = 0; i < 3; i++) { br = dig(a, i) - br < dig(b, i) ? 1 : 0; n += br; } return n; }
  function addPair(regroup) {
    for (let t = 0; t < 5000; t++) {
      const a = ri(104, 880), b = chance(.3) ? ri(13, 98) : ri(102, 880);
      if (a + b > 999 || (carries(a, b) > 0) !== regroup) continue;
      return [a, b];
    }
    return regroup ? [268, 157] : [234, 152];
  }
  function subPair(regroup, acrossZero) {
    for (let t = 0; t < 8000; t++) {
      const a = ri(210, 999), b = chance(.3) ? ri(14, 98) : ri(105, a - 15);
      if ((borrows(a, b) > 0) !== regroup) continue;
      if (regroup && (dig(a, 1) === 0 && dig(a, 0) < dig(b, 0)) !== !!acrossZero) continue;
      return [a, b];
    }
    return regroup ? (acrossZero ? [503, 278] : [523, 278]) : [786, 253];
  }
  function addSteps(a, b) {
    const lines = [], cr = [0, 0, 0, 0]; let c = 0;
    for (let i = 0; i < 3; i++) {
      const x = dig(a, i), y = dig(b, i), s = x + y + c;
      let line = `<b>${PLACE[i]}:</b> ${M(`${x} + ${y}${c ? ' + 1' : ''} = ${s}`)}.`;
      if (s >= 10 && i < 2) line += ` ממירים 10 ${PLACE[i]} ל${i === 0 ? 'עשרת אחת' : 'מאה אחת'}: כותבים ${M(s % 10)} ומעבירים 1 לטור ה${PLACE[i + 1]}.`;
      lines.push(line); c = s >= 10 ? 1 : 0; cr[i + 1] = c;
    }
    return { lines, carries: cr };
  }
  function subSteps(a, b) {
    const top = [dig(a, 0), dig(a, 1), dig(a, 2)], bot = [dig(b, 0), dig(b, 1), dig(b, 2)], lines = [];
    const left = (n, i) => n === 0 ? (i === 1 ? 'לא נשארו עשרות' : 'לא נשארו מאות') : n === 1 ? (i === 1 ? 'נשארה עשרת אחת' : 'נשארה מאה אחת') : `נשארו ${n} ${PLACE[i]}`;
    if (top[0] >= bot[0]) lines.push(`<b>אחדות:</b> ${M(`${top[0]} − ${bot[0]} = ${top[0] - bot[0]}`)}.`);
    else if (top[1] > 0) { lines.push(`<b>אחדות:</b> ${M(top[0])} קטן מ־${M(bot[0])}, לכן ממירים עשרת אחת ל־10 אחדות: ${M(`${top[0] + 10} − ${bot[0]} = ${top[0] + 10 - bot[0]}`)}. בטור העשרות ${left(top[1] - 1, 1)}.`); top[1] -= 1; }
    else { lines.push(`<b>אחדות:</b> ${M(top[0])} קטן מ־${M(bot[0])}, ובטור העשרות יש 0. לכן ממירים קודם מאה אחת ל־10 עשרות, ואז עשרת אחת ל־10 אחדות: ${M(`${top[0] + 10} − ${bot[0]} = ${top[0] + 10 - bot[0]}`)}. עכשיו יש 9 עשרות, ובטור המאות ${left(top[2] - 1, 2)}.`); top[1] = 9; top[2] -= 1; }
    if (top[1] >= bot[1]) lines.push(`<b>עשרות:</b> ${M(`${top[1]} − ${bot[1]} = ${top[1] - bot[1]}`)}.`);
    else { lines.push(`<b>עשרות:</b> ${M(top[1])} קטן מ־${M(bot[1])}, לכן ממירים מאה אחת ל־10 עשרות: ${M(`${top[1] + 10} − ${bot[1]} = ${top[1] + 10 - bot[1]}`)}. בטור המאות ${left(top[2] - 1, 2)}.`); top[2] -= 1; }
    lines.push(`<b>מאות:</b> ${M(`${top[2]} − ${bot[2]} = ${top[2] - bot[2]}`)}.`);
    return { lines };
  }
  const solveAdd = (a, b) => { const s = addSteps(a, b); return vertHtml(a, b, '+', { result: a + b, carries: s.carries }) + steps(s.lines) + `<p>התשובה: ${M(f(a + b))}.</p>`; };
  const solveSub = (a, b) => vertHtml(a, b, '−', { result: a - b }) + steps(subSteps(a, b).lines) + `<p>התשובה: ${M(f(a - b))}. בדיקה בחיבור: ${M(`${a - b} + ${b} = ${a}`)}.</p>`;

  /** Factors, the harder rows of the table more often. */
  const fac = () => weighted([[1, 2], [2, 3], [2, 4], [1, 5], [3, 6], [3, 7], [3, 8], [3, 9], [1, 10]]);
  function trick(a, b) {
    const has = n => a === n || b === n, other = n => a === n ? b : a;
    if (has(10)) return 'כשכופלים ב־10 כותבים את המספר ומוסיפים לו 0 בסוף.';
    if (has(2)) { const x = other(2); return `כפל ב־2 הוא המספר ועוד עצמו: ${M(`${x} + ${x} = ${2 * x}`)}.`; }
    if (has(5)) { const x = other(5); return `כפל ב־5 הוא חצי מכפל ב־10: ${M(`${x} × 10 = ${10 * x}`)}, וחצי מזה הוא ${M(5 * x)}.`; }
    if (has(9)) { const x = other(9); return `דרך נוחה: ${M(`${x} × 10 = ${10 * x}`)}, ומחסרים ${M(x)} אחד: ${M(`${10 * x} − ${x} = ${9 * x}`)}.`; }
    if (has(4)) { const x = other(4); return `כפל ב־4 הוא להכפיל פעמיים: ${M(`${x} × 2 = ${2 * x}`)}, ואז ${M(`${2 * x} × 2 = ${4 * x}`)}.`; }
    if (has(3)) { const x = other(3); return `דרך נוחה: ${M(`${x} × 2 = ${2 * x}`)}, ועוד ${M(x)} אחד: ${M(`${2 * x} + ${x} = ${3 * x}`)}.`; }
    if (has(6)) { const x = other(6); return `דרך נוחה: ${M(`${x} × 5 = ${5 * x}`)}, ועוד ${M(x)} אחד: ${M(`${5 * x} + ${x} = ${6 * x}`)}.`; }
    if (has(8)) { const x = other(8); return `כפל ב־8 הוא להכפיל שלוש פעמים: ${M(`${x} → ${2 * x} → ${4 * x} → ${8 * x}`)}.`; }
    const x = other(7); return `דרך נוחה: ${M(`${x} × 5 = ${5 * x}`)} ו־${M(`${x} × 2 = ${2 * x}`)}. יחד: ${M(`${5 * x} + ${2 * x} = ${7 * x}`)}.`;
  }
  function sideExpr(kind) {
    if (kind === 'mul') { const a = ri(2, 10), b = ri(2, 10); return [`${a} × ${b}`, a * b]; }
    if (kind === 'div') { const a = ri(2, 10), b = ri(2, 10); return [`${a * b} ÷ ${a}`, b]; }
    if (kind === 'add') { const a = ri(5, 60), b = ri(4, 39); return [`${a} + ${b}`, a + b]; }
    const a = ri(20, 99), b = ri(3, a - 2); return [`${a} − ${b}`, a - b];
  }
  /** Another expression of the given kind with the same value, or null. */
  function equalTo(V, kind, not) {
    const out = [];
    if (kind === 'mul') { for (let a = 2; a <= 10; a++) if (V % a === 0 && V / a >= 2 && V / a <= 10) out.push(`${a} × ${V / a}`); }
    else if (kind === 'div') { for (let d = 2; d <= 10; d++) if (V >= 2 && V <= 10) out.push(`${V * d} ÷ ${d}`); }
    else if (kind === 'add') { if (V >= 6) { const a = ri(2, V - 2); out.push(`${a} + ${V - a}`); } }
    else { const k = ri(3, 30); out.push(`${V + k} − ${k}`); }
    const ok = out.filter(e => e !== not && e.split(' ').reverse().join(' ') !== not);
    return ok.length ? [pick(ok), V] : null;
  }
  function compareQ(kL, kR) {
    const L = sideExpr(kL); let R = chance(.28) ? equalTo(L[1], kR, L[0]) : null;
    for (let t = 0; !R && t < 40; t++) { const c = sideExpr(kR); if (Math.abs(c[1] - L[1]) <= 24 && c[0] !== L[0]) R = c; }
    if (!R) R = sideExpr(kR);
    const sign = L[1] < R[1] ? '<' : L[1] > R[1] ? '>' : '=', word = sign === '<' ? 'קטן מ־' : sign === '>' ? 'גדול מ־' : 'שווה ל־';
    return q({ prompt: 'איזה סימן מתאים במקום העיגול?', expr: `${L[0]} ${CIRC} ${R[0]}`, options: mopts(['<', '>', '=']), answer: sign, hint: 'חשבו כל צד בנפרד, ואז השוו בין שתי התוצאות.', solution: `${M(`${L[0]} = ${L[1]}`)} וגם ${M(`${R[0]} = ${R[1]}`)}. ${M(L[1])} ${word}${M(R[1])}, לכן הסימן המתאים הוא ${M(esc(sign))}.` });
  }

  /* ------------------------------------------------------------------ registry */
  const T = {};
  const reg = (topic, weight, name, fn) => { (T[topic] = T[topic] || []).push([weight, name, fn]); };

  /* ================================================================== 1. פעולות במספרים טבעיים */
  reg('ops', 14, 'terms', () => {
    const kind = pick(['add', 'sub', 'mul', 'div']);
    const NAMES = { add: 'סכום', sub: 'הפרש', mul: 'מכפלה', div: 'מנה' }, OPS = { add: 'חיבור', sub: 'חיסור', mul: 'כפל', div: 'חילוק' };
    let a, b, c, s;
    if (kind === 'add') { a = ri(12, 60); b = ri(11, 38); c = a + b; s = '+'; }
    else if (kind === 'sub') { a = ri(40, 98); b = ri(11, a - 10); c = a - b; s = '−'; }
    else if (kind === 'mul') { a = ri(3, 9); do { b = ri(3, 9); } while (b === a); c = a * b; s = '×'; }
    else { b = ri(2, 9); c = ri(2, 9); a = b * c; s = '÷'; }
    const ex = M(`${a} ${s} ${b} = ${c}`);
    const rule = 'התוצאה של חיבור נקראת <b>סכום</b>, של חיסור — <b>הפרש</b>, של כפל — <b>מכפלה</b>, ושל חילוק — <b>מנה</b>.';
    const v = weighted([[5, 'result'], [3, 'op'], [2, 'parts']]);
    if (v === 'op') return q({ prompt: `באיזו פעולה התוצאה נקראת <b>${NAMES[kind]}</b>?`, options: ['חיבור', 'חיסור', 'כפל', 'חילוק'], answer: OPS[kind], hint: 'סכום, הפרש, מכפלה, מנה — לכל פעולה יש שם לתוצאה שלה.', solution: rule });
    if (v === 'parts' && kind === 'div') {
      const askDivisor = chance(.5);
      return q({ prompt: `בתרגיל ${ex} — איך נקרא המספר ${M(askDivisor ? b : a)}?`, options: ['מחולק', 'מחלק', 'מנה'], answer: askDivisor ? 'מחלק' : 'מחולק', hint: 'המספר שמחלקים אותו הוא המחולק. המספר שמחלקים בו הוא המחלק.', solution: `${M(a)} הוא ה<b>מחולק</b> (אותו מחלקים), ${M(b)} הוא ה<b>מחלק</b> (בו מחלקים), ו־${M(c)} היא ה<b>מנה</b> (התוצאה).` });
    }
    if (v === 'parts' && kind === 'mul') return q({ prompt: `בתרגיל ${ex} — איך נקראים המספרים ${M(a)} ו־${M(b)}?`, options: ['גורמים', 'מחוברים', 'מנות'], answer: 'גורמים', hint: 'בחיבור יש מחוברים. ומה יש בכפל?', solution: `המספרים שכופלים נקראים <b>גורמים</b>, והתוצאה ${M(c)} נקראת <b>מכפלה</b>.` });
    if (v === 'parts' && kind === 'add') return q({ prompt: `בתרגיל ${ex} — איך נקראים המספרים ${M(a)} ו־${M(b)}?`, options: ['מחוברים', 'גורמים', 'הפרשים'], answer: 'מחוברים', hint: 'מחברים אותם — לכן הם נקראים...', solution: `המספרים שמחברים נקראים <b>מחוברים</b>, והתוצאה ${M(c)} נקראת <b>סכום</b>.` });
    return q({ prompt: `בתרגיל ${ex} — איך נקרא המספר ${M(c)}?`, options: ['סכום', 'הפרש', 'מכפלה', 'מנה'], answer: NAMES[kind], hint: `זו התוצאה של תרגיל ${OPS[kind]}.`, solution: rule });
  });

  reg('ops', 32, 'order', () => {
    const type = weighted([[5, 'priority'], [4, 'brackets'], [2, 'left'], [2, 'first']]);
    const a = ri(3, 30), b = ri(2, 9), c = ri(2, 9);
    if (type === 'priority') {
      const hint = 'כפל וחילוק קודמים לחיבור ולחיסור.';
      const first = (e, v) => `קודם ${e.includes('÷') ? 'החילוק' : 'הכפל'}: ${M(`${e} = ${v}`)}.`;
      switch (ri(0, 5)) {
        case 0: return calc(`${a} + ${b} × ${c}`, a + b * c, hint, `${first(`${b} × ${c}`, b * c)} אחר כך: ${M(`${a} + ${b * c} = ${a + b * c}`)}.`);
        case 1: return calc(`${b} × ${c} + ${a}`, b * c + a, hint, `${first(`${b} × ${c}`, b * c)} אחר כך: ${M(`${b * c} + ${a} = ${b * c + a}`)}.`);
        case 2: { const x = b * c + a; return calc(`${x} − ${b} × ${c}`, a, hint, `${first(`${b} × ${c}`, b * c)} אחר כך: ${M(`${x} − ${b * c} = ${a}`)}.`); }
        case 3: { const d = ri(2, 9), k = ri(2, 9), n = d * k; return calc(`${a} + ${n} ÷ ${d}`, a + k, hint, `${first(`${n} ÷ ${d}`, k)} אחר כך: ${M(`${a} + ${k} = ${a + k}`)}.`); }
        case 4: { const d = ri(2, 9), k = ri(3, 9), n = d * k, m = ri(1, k - 1); return calc(`${n} ÷ ${d} − ${m}`, k - m, hint, `${first(`${n} ÷ ${d}`, k)} אחר כך: ${M(`${k} − ${m} = ${k - m}`)}.`); }
        default: { const m = ri(1, b * c - 1); return calc(`${b} × ${c} − ${m}`, b * c - m, hint, `${first(`${b} × ${c}`, b * c)} אחר כך: ${M(`${b * c} − ${m} = ${b * c - m}`)}.`); }
      }
    }
    if (type === 'brackets') {
      const hint = 'קודם פותרים את מה שבתוך הסוגריים.';
      const inb = (e, v) => `קודם הסוגריים: ${M(`${e} = ${v}`)}.`;
      switch (ri(0, 4)) {
        case 0: { const p = ri(2, 7), r = ri(1, 10 - p), s = p + r; return calc(`(${p} + ${r}) × ${c}`, s * c, hint, `${inb(`${p} + ${r}`, s)} אחר כך: ${M(`${s} × ${c} = ${s * c}`)}.`); }
        case 1: { const d = ri(2, 9), y = ri(1, 9), x = d + y; return calc(`${c} × (${x} − ${y})`, c * d, hint, `${inb(`${x} − ${y}`, d)} אחר כך: ${M(`${c} × ${d} = ${c * d}`)}.`); }
        case 2: { const p = ri(3, 20), r = ri(2, 15), res = ri(1, 40), x = p + r + res; return calc(`${x} − (${p} + ${r})`, res, hint, `${inb(`${p} + ${r}`, p + r)} אחר כך: ${M(`${x} − ${p + r} = ${res}`)}.`); }
        case 3: { const d = ri(2, 9), k = ri(2, 9), s = d * k, p = ri(1, s - 1), r = s - p; return calc(`(${p} + ${r}) ÷ ${d}`, k, hint, `${inb(`${p} + ${r}`, s)} אחר כך: ${M(`${s} ÷ ${d} = ${k}`)}.`); }
        default: { const p = ri(8, 30), r = ri(2, p - 2), inner = p - r, x = inner + ri(1, 40); return calc(`${x} − (${p} − ${r})`, x - inner, hint, `${inb(`${p} − ${r}`, inner)} אחר כך: ${M(`${x} − ${inner} = ${x - inner}`)}.`); }
      }
    }
    const x = ri(40, 90), m = ri(5, 25), p = ri(3, 14);
    if (type === 'left') {
      const hint = 'כשיש רק חיבור וחיסור, פותרים לפי הסדר — משמאל לימין.';
      if (chance(.5)) return calc(`${x} − ${m} + ${p}`, x - m + p, hint, `פותרים משמאל לימין: ${M(`${x} − ${m} = ${x - m}`)}, ואז ${M(`${x - m} + ${p} = ${x - m + p}`)}.`);
      return calc(`${x} − ${m} − ${p}`, x - m - p, hint, `פותרים משמאל לימין: ${M(`${x} − ${m} = ${x - m}`)}, ואז ${M(`${x - m} − ${p} = ${x - m - p}`)}.`);
    }
    const v = ri(0, 2);
    if (v === 0) return q({ prompt: `מה מחשבים קודם בתרגיל ${M(`${a} + ${b} × ${c}`)}?`, options: shuffle(mopts([`${b} × ${c}`, `${a} + ${b}`])), answer: `${b} × ${c}`, hint: 'כפל וחילוק קודמים לחיבור ולחיסור.', solution: `קודם מחשבים את הכפל ${M(`${b} × ${c}`)}, ורק אחר כך מחברים.` });
    if (v === 1) return q({ prompt: `מה מחשבים קודם בתרגיל ${M(`(${a} + ${b}) × ${c}`)}?`, options: shuffle(mopts([`${b} × ${c}`, `${a} + ${b}`])), answer: `${a} + ${b}`, hint: 'שימו לב לסוגריים.', solution: `קודם מחשבים את מה שבתוך הסוגריים: ${M(`${a} + ${b}`)}.` });
    return q({ prompt: `מה מחשבים קודם בתרגיל ${M(`${x} − ${m} + ${p}`)}?`, options: shuffle(mopts([`${x} − ${m}`, `${m} + ${p}`])), answer: `${x} − ${m}`, hint: 'כשיש רק חיבור וחיסור — פותרים משמאל לימין.', solution: `אין כאן כפל, חילוק או סוגריים, לכן פותרים משמאל לימין: קודם ${M(`${x} − ${m}`)}.` });
  });

  reg('ops', 12, 'zeroOne', () => {
    const n = ri(2, 60);
    const [e, ans, why] = pick([
      [`${n} × 0`, 0, 'כל מספר כפול 0 שווה 0.'], [`0 × ${n}`, 0, 'אפס כפול כל מספר שווה 0.'],
      [`${n} × 1`, n, 'כשכופלים ב־1 המספר לא משתנה.'], [`1 × ${n}`, n, 'כשכופלים ב־1 המספר לא משתנה.'],
      [`${n} ÷ 1`, n, 'כשמחלקים ב־1 המספר לא משתנה.'], [`${n} ÷ ${n}`, 1, 'מספר שמחלקים בעצמו שווה 1.'],
      [`0 ÷ ${n}`, 0, 'אפס שמחלקים במספר אחר שווה 0.'], [`${n} + 0`, n, 'כשמוסיפים 0 המספר לא משתנה.'],
      [`${n} − 0`, n, 'כשמחסרים 0 המספר לא משתנה.'], [`${n} − ${n}`, 0, 'מספר פחות עצמו שווה 0.']]);
    return calc(e, ans, 'היזכרו בתכונות המיוחדות של 0 ושל 1.', `${M(`${e} = ${ans}`)}. ${why}`);
  });

  reg('ops', 12, 'sign', () => {
    for (let t = 0; t < 300; t++) {
      const op = pick(['+', '−', '×', '÷']); let a, b;
      if (op === '÷') { b = ri(2, 9); a = b * ri(2, 9); } else if (op === '×') { a = ri(2, 9); b = ri(2, 9); } else if (op === '−') { a = ri(10, 60); b = ri(2, a - 1); } else { a = ri(4, 50); b = ri(2, 30); }
      const all = { '+': a + b, '−': a - b, '×': a * b, '÷': a % b === 0 ? a / b : NaN }, c = all[op];
      if (Object.keys(all).filter(k => all[k] === c).length !== 1) continue;
      return q({ prompt: 'איזה סימן פעולה מתאים במקום העיגול?', expr: `${a} ${CIRC} ${b} = ${c}`, options: mopts(['+', '−', '×', '÷']), answer: op, hint: `בדקו: התוצאה ${c} גדולה מ־${a} או קטנה ממנו?`, solution: `${M(`${a} ${op} ${b} = ${c}`)}.`, meta: { sign: [a, b, c] } });
    }
    return null;
  });

  reg('ops', 10, 'compare', () => compareQ(pick(['mul', 'div', 'add', 'sub']), pick(['mul', 'div', 'add', 'sub'])));

  reg('ops', 10, 'swap', () => {
    const a = ri(3, 9); let b; do { b = ri(3, 9); } while (b === a);
    const x = ri(12, 60), y = ri(11, 40), d = ri(2, 9), n = d * ri(2, 9);
    const [e, ok, why] = pick([
      [`${x} + ${y} = ${y} + ${x}`, true, 'בחיבור מותר להחליף את סדר המחוברים — הסכום לא משתנה.'],
      [`${a} × ${b} = ${b} × ${a}`, true, 'בכפל מותר להחליף את סדר הגורמים — המכפלה לא משתנה.'],
      [`${x + y} − ${y} = ${y} − ${x + y}`, false, 'בחיסור אסור להחליף את הסדר — התוצאה משתנה.'],
      [`${n} ÷ ${d} = ${d} ÷ ${n}`, false, 'בחילוק אסור להחליף את הסדר — התוצאה משתנה.'],
      [`${a} × 3 = ${a} + ${a} + ${a}`, true, 'כפל הוא חיבור חוזר: 3 פעמים אותו מספר.'],
      [`${a} × ${b} = ${a} + ${b}`, false, `${M(`${a} × ${b} = ${a * b}`)}, אבל ${M(`${a} + ${b} = ${a + b}`)}.`],
      [`${x} × 0 = ${x}`, false, 'כל מספר כפול 0 שווה 0.'],
      [`${x} × 1 = ${x}`, true, 'כשכופלים ב־1 המספר לא משתנה.']]);
    return q({ prompt: 'נכון או לא נכון?', expr: e, options: TRUE_FALSE, answer: ok ? 'נכון' : 'לא נכון', hint: 'חשבו כל צד בנפרד — או היזכרו: באילו פעולות מותר להחליף את הסדר?', solution: `${ok ? 'נכון' : 'לא נכון'}. ${why}` });
  });

  reg('ops', 10, 'inverse', () => {
    const v = ri(0, 2);
    if (v === 0) { const a = fac(), b = fac(), c = a * b; return q({ prompt: `ידוע ש־${M(`${a} × ${b} = ${c}`)}. כמה הם ${M(`${c} ÷ ${b}`)}?`, answer: a, hint: 'חילוק הוא הפעולה ההפוכה לכפל.', solution: `חילוק הוא הפעולה ההפוכה לכפל: אם ${M(`${a} × ${b} = ${c}`)}, אז ${M(`${c} ÷ ${b} = ${a}`)}.` }); }
    const a = ri(120, 480), b = ri(110, 450), t = a + b;
    if (v === 1) return q({ prompt: `ידוע ש־${M(`${a} + ${b} = ${t}`)}. כמה הם ${M(`${t} − ${a}`)}?`, answer: b, hint: 'חיסור הוא הפעולה ההפוכה לחיבור. לא צריך לחשב מחדש!', solution: `חיסור הוא הפעולה ההפוכה לחיבור: אם ${M(`${a} + ${b} = ${t}`)}, אז ${M(`${t} − ${a} = ${b}`)}.` });
    return q({ prompt: `ידוע ש־${M(`${t} − ${b} = ${a}`)}. כמה הם ${M(`${a} + ${b}`)}?`, answer: t, hint: 'חיבור הוא הפעולה ההפוכה לחיסור. לא צריך לחשב מחדש!', solution: `חיבור הוא הפעולה ההפוכה לחיסור: אם ${M(`${t} − ${b} = ${a}`)}, אז ${M(`${a} + ${b} = ${t}`)}.` });
  });

  /* ================================================================== 2. חיבור וחיסור בתחום ה־1,000 */
  reg('addsub', 58, 'compute', () => {
    const kind = weighted([[10, 'add0'], [20, 'add1'], [10, 'sub0'], [16, 'sub1'], [5, 'subZero']]), isAdd = kind.startsWith('add');
    const [a, b] = isAdd ? addPair(kind === 'add1') : subPair(kind !== 'sub0', kind === 'subZero');
    const vertical = chance(.55), sign = isAdd ? '+' : '−';
    return q({ prompt: vertical ? 'פתרו במאונך:' : 'פתרו:', expr: vertical ? '' : `${a} ${sign} ${b} = ?`, visual: vertical ? vertHtml(a, b, sign) : '', answer: isAdd ? a + b : a - b,
      hint: isAdd ? 'מתחילים מהאחדות. אם יוצא 10 או יותר — ממירים 10 אחדות לעשרת אחת.' : 'מתחילים מהאחדות. אם אין מספיק כדי לחסר — ממירים עשרת אחת ל־10 אחדות.',
      solution: isAdd ? solveAdd(a, b) : solveSub(a, b), meta: { calc: [a, sign, b] } });
  });

  reg('addsub', 12, 'check', () => {
    const isAdd = chance(.5), [a, b] = isAdd ? addPair(true) : subPair(true, false), right = isAdd ? a + b : a - b, sign = isAdd ? '+' : '−';
    let shown = right, why = '';
    if (chance(.55)) {
      // the two classic slips: a regrouping that was forgotten, or the smaller digit taken from the bigger in every column
      const slip = [0, 1, 2].reduce((n, i) => n + (isAdd ? (dig(a, i) + dig(b, i)) % 10 : Math.abs(dig(a, i) - dig(b, i))) * 10 ** i, 0);
      shown = slip !== right && slip > 0 && chance(.7) ? slip : right + pick([10, -10, 100, -100]);
      if (shown <= 0 || shown === right) shown = right + 10;
      if (shown > 999) shown = right - 10;
      if (shown === slip) why = isAdd ? ' מי שקיבל את התוצאה הזו שכח להוסיף את מה שהומר לטור הבא.' : ' מי שקיבל את התוצאה הזו חיסר בכל טור את הספרה הקטנה מהגדולה, בלי המרה.';
    }
    const ok = shown === right;
    return q({ prompt: 'האם התרגיל פתור נכון?', expr: `${a} ${sign} ${b} = ${shown}`, options: YES_NO, answer: ok ? 'כן' : 'לא', hint: 'פתרו בעצמכם בדף, ואז השוו לתוצאה שכתובה.',
      solution: `<p>${ok ? 'כן, התרגיל פתור נכון.' : `לא. התוצאה הנכונה היא ${M(f(right))}, ולא ${M(f(shown))}.${why}`}</p>` + (isAdd ? solveAdd(a, b) : solveSub(a, b)) });
  });

  reg('addsub', 8, 'need', () => {
    const isAdd = chance(.5), sign = isAdd ? '+' : '−', mk = r => isAdd ? addPair(r) : subPair(r, false);
    const yes = mk(true), text = p => `${p[0]} ${sign} ${p[1]}`, opts = shuffle([yes, mk(false), mk(false)]).map(text);
    if (new Set(opts).size < 3) return null;
    let i = 0; while (i < 2 && (isAdd ? dig(yes[0], i) + dig(yes[1], i) < 10 : dig(yes[0], i) >= dig(yes[1], i))) i++;
    const why = isAdd ? `בטור ה${PLACE[i]}: ${M(`${dig(yes[0], i)} + ${dig(yes[1], i)} = ${dig(yes[0], i) + dig(yes[1], i)}`)} — זה 10 או יותר, ולכן צריך המרה.` : `בטור ה${PLACE[i]}: ${M(dig(yes[0], i))} קטן מ־${M(dig(yes[1], i))}, ולכן צריך המרה.`;
    return q({ prompt: 'באיזה תרגיל צריך המרה?', options: mopts(opts), answer: text(yes), hint: isAdd ? 'בדקו בכל טור: האם סכום הספרות הוא 10 או יותר?' : 'בדקו בכל טור: האם הספרה למעלה קטנה מהספרה שמחסרים ממנה?', solution: `בתרגיל ${M(text(yes))} — ${why} בשני התרגילים האחרים אפשר לפתור כל טור בלי המרה.` });
  });

  reg('addsub', 11, 'unknown', () => {
    const [a, b] = addPair(chance(.6)), t = a + b, prompt = 'איזה מספר מסתתר בריבוע?', hint = 'השתמשו בפעולה ההפוכה.';
    switch (ri(0, 3)) {
      case 0: return q({ prompt, expr: `${BOX} + ${b} = ${t}`, answer: a, hint, solution: `הפעולה ההפוכה לחיבור היא חיסור: ${M(`${t} − ${b} = ${a}`)}.` });
      case 1: return q({ prompt, expr: `${a} + ${BOX} = ${t}`, answer: b, hint, solution: `הפעולה ההפוכה לחיבור היא חיסור: ${M(`${t} − ${a} = ${b}`)}.` });
      case 2: return q({ prompt, expr: `${BOX} − ${b} = ${a}`, answer: t, hint, solution: `הפעולה ההפוכה לחיסור היא חיבור: ${M(`${a} + ${b} = ${t}`)}.` });
      default: return q({ prompt, expr: `${t} − ${BOX} = ${a}`, answer: b, hint: 'כמה צריך לחסר מהמספר הראשון כדי להגיע לתוצאה?', solution: `מחסרים את התוצאה מהמספר הראשון: ${M(`${t} − ${a} = ${b}`)}.` });
    }
  });

  reg('addsub', 11, 'round', () => {
    if (chance(.5)) { const A = ri(10, 90), B = ri(5, 100 - A); return calc(`${f(A * 10)} + ${f(B * 10)}`, (A + B) * 10, 'חשבו בעשרות שלמות — זה קל יותר.', `חושבים בעשרות: ${M(`${A} + ${B} = ${A + B}`)} עשרות, כלומר ${M(f((A + B) * 10))}.`, 'חשבו בראש:'); }
    const Tn = ri(30, 100), B = ri(5, Tn - 5);
    return calc(`${f(Tn * 10)} − ${f(B * 10)}`, (Tn - B) * 10, 'חשבו בעשרות שלמות — זה קל יותר.', `חושבים בעשרות: ${M(`${Tn} − ${B} = ${Tn - B}`)} עשרות, כלומר ${M(f((Tn - B) * 10))}.`, 'חשבו בראש:');
  });

  /* ================================================================== 3. לוח הכפל, כפל עם נעלמים */
  reg('mul', 26, 'fact', () => { const a = fac(), b = fac(), c = a * b; return q({ prompt: 'כמה הם?', expr: `${a} × ${b} = ?`, answer: c, hint: `${a} קבוצות של ${b}. אפשר להיעזר בתרגיל כפל שאתם כבר יודעים.`, solution: `${M(`${a} × ${b} = ${c}`)}. ${trick(a, b)}` }); });

  reg('mul', 18, 'unknown', () => {
    const a = fac(), b = fac(), c = a * b, first = chance(.5);
    return q({ prompt: 'איזה מספר מסתתר בריבוע?', expr: first ? `${BOX} × ${b} = ${c}` : `${a} × ${BOX} = ${c}`, answer: first ? a : b,
      hint: first ? `כמה כפול ${b} שווה ${c}?` : `${a} כפול כמה שווה ${c}?`,
      solution: `שואלים: ${first ? `כמה כפול ${M(b)}` : `${M(a)} כפול כמה`} שווה ${M(c)}? ${M(`${a} × ${b} = ${c}`)}. אפשר גם לחלק: ${M(`${c} ÷ ${first ? b : a} = ${first ? a : b}`)}.` });
  });

  reg('mul', 8, 'repeated', () => {
    const a = ri(3, 6), b = ri(2, 9), c = a * b, sum = Array(a).fill(b).join(' + ');
    if (chance(.5)) return q({ prompt: 'חשבו את החיבור החוזר:', expr: `${sum} = ?`, answer: c, hint: `כמה פעמים מופיע המספר ${b}? זה בעצם תרגיל כפל.`, solution: `המספר ${M(b)} מופיע ${a} פעמים, לכן ${M(`${a} × ${b} = ${c}`)}.` });
    const wrong = [`${b} × ${b}`, `${a} + ${b}`, `${a + 1} × ${b}`, `${a} × ${b + 1}`].filter(e => e !== `${a} × ${b}` && e !== `${b} × ${a}`);
    const opts = shuffle([`${a} × ${b}`, ...shuffle([...new Set(wrong)]).slice(0, 3)]);
    return q({ prompt: `איזה תרגיל כפל מתאים לחיבור ${M(sum)}?`, options: mopts(opts), answer: `${a} × ${b}`, hint: `ספרו כמה פעמים מופיע המספר ${b}.`, solution: `המספר ${M(b)} מופיע ${a} פעמים, לכן התרגיל המתאים הוא ${M(`${a} × ${b}`)}.` });
  });

  reg('mul', 7, 'array', () => {
    const a = ri(2, 6), b = ri(3, 9), c = a * b, visual = dotsSvg(a, b), why = `בציור ${a} שורות, ובכל שורה ${b} עיגולים: ${M(`${a} × ${b} = ${c}`)}.`;
    if (a === b || chance(.5)) return q({ prompt: 'כמה עיגולים יש בציור? חשבו בעזרת כפל, בלי לספור אחד־אחד.', visual, answer: c, hint: 'ספרו כמה שורות יש וכמה עיגולים בכל שורה.', solution: why });
    const opts = shuffle([...new Set([`${a} × ${b}`, `${a} + ${b}`, `${a + 1} × ${b}`, `${a} × ${b - 1}`])]);
    return q({ prompt: 'איזה תרגיל מתאים לציור?', visual, options: mopts(opts), answer: `${a} × ${b}`, hint: 'ספרו כמה שורות יש וכמה עיגולים בכל שורה.', solution: why });
  });

  const EQ = []; for (let a = 2; a <= 10; a++) for (let b = a; b <= 10; b++) for (let c = a + 1; c <= 10; c++) for (let d = c; d <= 10; d++) if (a * b === c * d) EQ.push([[a, b], [c, d]]);
  reg('mul', 7, 'compare', () => {
    let L, R;
    if (chance(.3)) { const e = pick(EQ), flip = chance(.5); L = shuffle(e[flip ? 1 : 0]); R = shuffle(e[flip ? 0 : 1]); }
    else { do { L = [fac(), fac()]; R = [fac(), fac()]; } while (Math.abs(L[0] * L[1] - R[0] * R[1]) > 20 || (L[0] === R[0] && L[1] === R[1])); }
    const lv = L[0] * L[1], rv = R[0] * R[1], sign = lv < rv ? '<' : lv > rv ? '>' : '=', word = sign === '<' ? 'קטן מ־' : sign === '>' ? 'גדול מ־' : 'שווה ל־';
    return q({ prompt: 'איזה סימן מתאים במקום העיגול?', expr: `${L[0]} × ${L[1]} ${CIRC} ${R[0]} × ${R[1]}`, options: mopts(['<', '>', '=']), answer: sign, hint: 'חשבו כל מכפלה בנפרד, ואז השוו.', solution: `${M(`${L[0]} × ${L[1]} = ${lv}`)} וגם ${M(`${R[0]} × ${R[1]} = ${rv}`)}. ${M(lv)} ${word}${M(rv)}, לכן הסימן הוא ${M(esc(sign))}.` });
  });

  reg('mul', 6, 'which', () => {
    const a = fac(), b = fac(), c = a * b, used = new Set([c]), ds = [];
    for (const p of shuffle([[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1], [a + 1, b - 1], [a - 1, b + 1], [a + 2, b]])) {
      const v = p[0] * p[1];
      if (p[0] < 2 || p[1] < 2 || p[0] > 10 || p[1] > 10 || used.has(v)) continue;
      used.add(v); ds.push(p); if (ds.length === 3) break;
    }
    if (ds.length < 3) return null;
    const text = p => `${p[0]} × ${p[1]}`, all = shuffle([[a, b], ...ds]);
    return q({ prompt: `לאיזה תרגיל התוצאה היא ${M(c)}?`, options: mopts(all.map(text)), answer: text([a, b]), hint: 'חשבו כל תרגיל בנפרד.', solution: steps(all.map(p => M(`${text(p)} = ${p[0] * p[1]}`))) + `<p>התרגיל שתוצאתו ${M(c)} הוא ${M(text([a, b]))}.</p>` });
  });

  reg('mul', 6, 'trueFalse', () => {
    const a = fac(), b = fac(), c = a * b, ok = chance(.45); let shown = c;
    if (!ok) { shown = c + pick([a, -a, b, -b, 1, -1, 2]); if (shown <= 0 || shown === c) shown = c + a; }
    return q({ prompt: 'נכון או לא נכון?', expr: `${a} × ${b} = ${shown}`, options: TRUE_FALSE, answer: ok ? 'נכון' : 'לא נכון', hint: 'חשבו בעצמכם את התרגיל ובדקו.', solution: ok ? `נכון: ${M(`${a} × ${b} = ${c}`)}.` : `לא נכון. ${M(`${a} × ${b} = ${c}`)}, ולא ${M(shown)}.` });
  });

  reg('mul', 6, 'neighbor', () => {
    const a = ri(2, 9), b = fac(), c = a * b;
    if (a === b) return null;
    if (chance(.4)) return q({ prompt: `ידוע ש־${M(`${a} × ${b} = ${c}`)}. כמה הם ${M(`${b} × ${a}`)}?`, answer: c, hint: 'מה קורה למכפלה כשמחליפים את סדר הגורמים?', solution: `כשמחליפים את סדר הגורמים המכפלה לא משתנה, לכן גם ${M(`${b} × ${a} = ${c}`)}.` });
    return q({ prompt: `ידוע ש־${M(`${a} × ${b} = ${c}`)}. כמה הם ${M(`${a + 1} × ${b}`)}?`, answer: c + b, hint: `יש עכשיו קבוצה אחת נוספת של ${b}.`, solution: `מוסיפים עוד קבוצה אחת של ${M(b)}: ${M(`${c} + ${b} = ${c + b}`)}.` });
  });

  reg('mul', 6, 'skip', () => {
    const step = ri(2, 10), start = ri(1, 5), list = [0, 1, 2, 3, 4].map(i => (start + i) * step);
    if (chance(.4)) { const hole = ri(1, 3); return q({ prompt: `איזה מספר חסר בסדרת הכפולות של ${step}?`, expr: list.map((x, i) => i === hole ? BOX : x).join(' , '), answer: list[hole], hint: 'בכמה גדל כל מספר לעומת המספר שלפניו?', solution: `בכל צעד מוסיפים ${M(step)}: ${M(`${list[hole - 1]} + ${step} = ${list[hole]}`)}.`, meta: { seq: true } }); }
    return q({ prompt: `מה המספר הבא בסדרת הכפולות של ${step}?`, expr: `${list.slice(0, 4).join(' , ')} , ${BOX}`, answer: list[4], hint: 'בכמה גדל כל מספר לעומת המספר שלפניו?', solution: `בכל צעד מוסיפים ${M(step)}: ${M(`${list[3]} + ${step} = ${list[4]}`)}.`, meta: { seq: true } });
  });

  reg('mul', 8, 'table', () => {
    const cols = shuffle([2, 3, 4, 5, 6, 7, 8, 9, 10]).slice(0, 3), rows = shuffle([2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 3), hr = ri(0, 2), hc = ri(0, 2), header = chance(.3);
    const ask = '<td class="ask">?</td>';
    const visual = `<table class="mt" dir="ltr"><tr><th class="x">×</th>${cols.map(c => `<th>${c}</th>`).join('')}</tr>${rows.map((r, i) => `<tr>${header && i === hr ? '<th class="ask">?</th>' : `<th>${r}</th>`}${cols.map((c, j) => !header && i === hr && j === hc ? ask : `<td>${r * c}</td>`).join('')}</tr>`).join('')}</table>`;
    if (header) return q({ prompt: 'איזה מספר מסתתר מאחורי סימן השאלה בלוח הכפל?', visual, answer: rows[hr], hint: `הסתכלו על השורה של סימן השאלה: איזה מספר כפול ${cols[0]} נותן ${rows[hr] * cols[0]}?`, solution: `בשורה הזו: ${M(`${rows[hr] * cols[0]} ÷ ${cols[0]} = ${rows[hr]}`)}. בדיקה: ${M(`${rows[hr]} × ${cols[1]} = ${rows[hr] * cols[1]}`)}.` });
    return q({ prompt: 'איזה מספר חסר בלוח הכפל?', visual, answer: rows[hr] * cols[hc], hint: 'כופלים את המספר שבתחילת השורה במספר שבראש הטור.', solution: `כופלים את המספר שבתחילת השורה במספר שבראש הטור: ${M(`${rows[hr]} × ${cols[hc]} = ${rows[hr] * cols[hc]}`)}.` });
  });

  /* ================================================================== 4. חילוק, חילוק עם נעלמים */
  const divPair = () => { const a = fac(), b = fac(); return [a * b, a, b]; }; // n ÷ a = b

  reg('div', 26, 'fact', () => { const [n, a, b] = divPair(); return q({ prompt: 'כמה הם?', expr: `${n} ÷ ${a} = ?`, answer: b, hint: `איזה מספר כפול ${a} שווה ${n}?`, solution: `${M(`${a} × ${b} = ${n}`)}, לכן ${M(`${n} ÷ ${a} = ${b}`)}.` }); });

  reg('div', 22, 'unknown', () => {
    const [n, a, b] = divPair(), prompt = 'איזה מספר מסתתר בריבוע?';
    if (chance(.5)) return q({ prompt, expr: `${n} ÷ ${BOX} = ${b}`, answer: a, hint: `${b} כפול כמה שווה ${n}?`, solution: `שואלים: ${M(n)} לחלק לכמה שווה ${M(b)}? ${M(`${b} × ${a} = ${n}`)}, לכן המספר החסר הוא ${M(a)}. אפשר גם לחלק: ${M(`${n} ÷ ${b} = ${a}`)}.` });
    return q({ prompt, expr: `${BOX} ÷ ${a} = ${b}`, answer: n, hint: 'הפעולה ההפוכה לחילוק היא כפל.', solution: `הפעולה ההפוכה לחילוק היא כפל: ${M(`${b} × ${a} = ${n}`)}, לכן המספר החסר הוא ${M(n)}.` });
  });

  reg('div', 8, 'helper', () => {
    const [n, a, b] = divPair();
    if (b < 3 || a === b) return null;
    const right = `${a} × ${b} = ${n}`, opts = shuffle([right, `${a} × ${b + 1} = ${a * (b + 1)}`, `${a} + ${b} = ${a + b}`, `${a} × ${b - 1} = ${a * (b - 1)}`]);
    return q({ prompt: `איזה תרגיל כפל עוזר לפתור את ${M(`${n} ÷ ${a}`)}?`, options: mopts(opts), answer: right, long: true, hint: `מחפשים תרגיל כפל שהתוצאה שלו היא ${n}.`, solution: `${M(right)}, ולכן ${M(`${n} ÷ ${a} = ${b}`)}. כפל וחילוק הם פעולות הפוכות.` });
  });

  reg('div', 7, 'fromMul', () => {
    const [n, a, b] = divPair();
    if (a === b) return null;
    return q({ prompt: `ידוע ש־${M(`${a} × ${b} = ${n}`)}. כמה הם ${M(`${n} ÷ ${b}`)}?`, answer: a, hint: 'חילוק הוא הפעולה ההפוכה לכפל.', solution: `אם ${M(`${a} × ${b} = ${n}`)}, אז ${M(`${n} ÷ ${b} = ${a}`)} וגם ${M(`${n} ÷ ${a} = ${b}`)}.` });
  });

  reg('div', 8, 'groups', () => {
    const groups = ri(2, 5), per = ri(2, 6), n = groups * per, visual = groupsSvg(groups, per);
    if (chance(.5)) return q({ prompt: `חילקו ${n} כדורים שווה בשווה ל־${groups} קופסאות. כמה כדורים יש בכל קופסה?`, visual, answer: per, hint: 'כתבו תרגיל חילוק: מספר הכדורים לחלק למספר הקופסאות.', solution: `${M(`${n} ÷ ${groups} = ${per}`)}, כי ${M(`${groups} × ${per} = ${n}`)}.` });
    return q({ prompt: `יש ${n} כדורים. בכל קופסה שמים ${per} כדורים. כמה קופסאות צריך?`, visual, answer: groups, hint: 'כמה פעמים נכנס מספר הכדורים שבקופסה אחת בתוך כל הכדורים?', solution: `${M(`${n} ÷ ${per} = ${groups}`)}, כי ${M(`${groups} × ${per} = ${n}`)}.` });
  });

  reg('div', 6, 'trueFalse', () => {
    const [n, a, b] = divPair(), ok = chance(.45); let shown = b;
    if (!ok) { shown = b + pick([1, -1, 2]); if (shown <= 0) shown = b + 1; }
    return q({ prompt: 'נכון או לא נכון?', expr: `${n} ÷ ${a} = ${shown}`, options: TRUE_FALSE, answer: ok ? 'נכון' : 'לא נכון', hint: 'בדקו בעזרת כפל.', solution: ok ? `נכון: ${M(`${a} × ${b} = ${n}`)}, לכן ${M(`${n} ÷ ${a} = ${b}`)}.` : `לא נכון. בדיקה בכפל: ${M(`${a} × ${shown} = ${a * shown}`)}, וזה לא ${M(n)}. התשובה הנכונה: ${M(`${n} ÷ ${a} = ${b}`)}.` });
  });

  reg('div', 6, 'compare', () => compareQ('div', pick(['div', 'div', 'mul'])));

  reg('div', 7, 'howMany', () => { const [n, a, b] = divPair(); return q({ prompt: `כמה פעמים נכנס ${M(a)} ב־${M(n)}?`, answer: b, hint: `${a} כפול כמה שווה ${n}?`, solution: `${M(`${a} × ${b} = ${n}`)}, לכן ${M(a)} נכנס ב־${M(n)} בדיוק ${b} פעמים: ${M(`${n} ÷ ${a} = ${b}`)}.` }); });

  reg('div', 5, 'which', () => {
    const [n, a, b] = divPair(), used = new Set([b]), all = [[n, a, b]];
    for (let t = 0; t < 60 && all.length < 4; t++) { const d = divPair(); if (!used.has(d[2]) && Math.abs(d[2] - b) <= 4) { used.add(d[2]); all.push(d); } }
    if (all.length < 4) return null;
    const text = d => `${d[0]} ÷ ${d[1]}`, list = shuffle(all);
    if (new Set(list.map(text)).size < 4) return null;
    return q({ prompt: `לאיזה תרגיל התוצאה היא ${M(b)}?`, options: mopts(list.map(text)), answer: text(all[0]), hint: 'חשבו כל תרגיל בנפרד.', solution: steps(list.map(d => M(`${text(d)} = ${d[2]}`))) + `<p>התרגיל שתוצאתו ${M(b)} הוא ${M(text(all[0]))}.</p>` });
  });

  reg('div', 5, 'family', () => {
    const [n, a, b] = divPair();
    if (a === b) return null;
    const right = `${n} ÷ ${b} = ${a}`, opts = shuffle([right, `${n} ÷ ${a} = ${a}`, `${n} ÷ ${b} = ${b}`, `${b} ÷ ${n} = ${a}`]);
    return q({ prompt: `ידוע ש־${M(`${a} × ${b} = ${n}`)}. איזה תרגיל חילוק נכון?`, options: mopts(opts), answer: right, long: true, hint: 'בתרגיל החילוק מחלקים את המכפלה באחד הגורמים — ומקבלים את הגורם השני.', solution: `מחלקים את המכפלה ${M(n)} באחד הגורמים ומקבלים את הגורם השני: ${M(right)}.` });
  });

  /* ================================================================== 5. בעיות מילוליות */
  const KIDS = [{ n: 'דנה', f: 1 }, { n: 'נועה', f: 1 }, { n: 'מאיה', f: 1 }, { n: 'תמר', f: 1 }, { n: 'יעל', f: 1 }, { n: 'שירה', f: 1 }, { n: 'עומר', f: 0 }, { n: 'איתי', f: 0 }, { n: 'דניאל', f: 0 }, { n: 'יונתן', f: 0 }, { n: 'אורי', f: 0 }, { n: 'רון', f: 0 }];
  const ITEMS = ['מדבקות', 'קלפים', 'גולות', 'בולים', 'חרוזים'];
  const PACKS = [
    { pl: 'שקיות', sg: 'שקית', items: 'סוכריות' }, { pl: 'קופסאות', sg: 'קופסה', items: 'עפרונות' }, { pl: 'סלסלות', sg: 'סלסלה', items: 'תפוחים' },
    { pl: 'מדפים', sg: 'מדף', items: 'ספרים' }, { pl: 'צלחות', sg: 'צלחת', items: 'עוגיות' }, { pl: 'חבילות', sg: 'חבילה', items: 'מדבקות' },
    { pl: 'אגרטלים', sg: 'אגרטל', items: 'פרחים' }, { pl: 'מגשים', sg: 'מגש', items: 'מאפים' },
    { pl: 'קבוצות', sg: 'קבוצה', items: 'ילדים', people: 1 }, { pl: 'שורות', sg: 'שורה', items: 'כיסאות', people: 1 }];
  const THINGS = PACKS.filter(p => !p.people);
  const GOODS = [{ sg: 'כרטיס', pl: 'כרטיסים', f: 0 }, { sg: 'מחברת', pl: 'מחברות', f: 1 }, { sg: 'גלידה', pl: 'גלידות', f: 1 }, { sg: 'כדור', pl: 'כדורים', f: 0 }, { sg: 'ספר', pl: 'ספרים', f: 0 }, { sg: 'בובה', pl: 'בובות', f: 1 }];
  const two = () => shuffle(KIDS).slice(0, 2);
  const mulWhy = (n, per, total, unitWord) => `יש ${n} קבוצות שוות של ${per}, לכן כופלים: ${M(`${n} × ${per} = ${total}`)}. התשובה: ${total} ${unitWord}.`;

  reg('word', 10, 'mulPacks', () => {
    const p = pick(PACKS), n = ri(2, 9), per = ri(2, 9);
    return q({ prompt: `יש ${n} ${p.pl}. בכל ${p.sg} יש ${per} ${p.items}. כמה ${p.items} יש בסך הכול?`, answer: n * per, hint: `יש ${n} קבוצות שוות, ובכל אחת ${per}. איזו פעולה מתאימה לקבוצות שוות?`, solution: mulWhy(n, per, n * per, p.items) });
  });
  reg('word', 5, 'mulPrice', () => {
    const g = pick(GOODS), n = ri(2, 9), p = ri(3, 10);
    return q({ prompt: `${g.sg} ${g.f ? 'אחת' : 'אחד'} עולה ${p} שקלים. כמה שקלים ${g.f ? 'עולות' : 'עולים'} ${n} ${g.pl}?`, answer: n * p, hint: `משלמים ${p} שקלים, ${n} פעמים.`, solution: `משלמים ${n} פעמים ${p} שקלים, לכן כופלים: ${M(`${n} × ${p} = ${n * p}`)}. התשובה: ${n * p} שקלים.` });
  });
  reg('word', 5, 'mulRate', () => {
    const k = pick(KIDS), n = ri(2, 9), per = ri(2, 9), i = k.f ? 0 : 1;
    const act = pick([{ v: ['קוראת', 'קורא'], fut: ['תקרא', 'יקרא'], what: 'עמודים' }, { v: ['פותרת', 'פותר'], fut: ['תפתור', 'יפתור'], what: 'תרגילים' }, { v: ['מציירת', 'מצייר'], fut: ['תצייר', 'יצייר'], what: 'ציורים' }]);
    return q({ prompt: `${k.n} ${act.v[i]} ${per} ${act.what} בכל יום. כמה ${act.what} ${act.fut[i]} ${k.n} ב־${n} ימים?`, answer: n * per, hint: `בכל יום אותו מספר: ${per}. וכך ${n} ימים.`, solution: `בכל יום ${per} ${act.what}, במשך ${n} ימים — כופלים: ${M(`${n} × ${per} = ${n * per}`)}. התשובה: ${n * per} ${act.what}.` });
  });
  reg('word', 5, 'mulTimes', () => {
    const [k1, k2] = two(), item = pick(ITEMS), a = ri(2, 9), b = ri(2, 9);
    return q({ prompt: `ל${k1.n} יש ${a} ${item}. ל${k2.n} יש פי ${b} ${item} מאשר ל${k1.n}. כמה ${item} יש ל${k2.n}?`, answer: a * b, hint: `״פי ${b}״ פירושו ${b} פעמים אותה כמות.`, solution: `״פי ${b}״ פירושו ${b} פעמים הכמות של ${k1.n}, לכן כופלים: ${M(`${a} × ${b} = ${a * b}`)}. התשובה: ${a * b} ${item}.` });
  });
  reg('word', 5, 'mulFacts', () => {
    const n = ri(2, 9), fct = pick([
      { one: 'למכונית יש 4 גלגלים', per: 4, ask: `כמה גלגלים יש ל־${n} מכוניות?`, u: 'גלגלים' }, { one: 'לעכביש יש 8 רגליים', per: 8, ask: `כמה רגליים יש ל־${n} עכבישים?`, u: 'רגליים' },
      { one: 'בשבוע יש 7 ימים', per: 7, ask: `כמה ימים יש ב־${n} שבועות?`, u: 'ימים' }, { one: 'ביד אחת יש 5 אצבעות', per: 5, ask: `כמה אצבעות יש ב־${n} ידיים?`, u: 'אצבעות' },
      { one: 'לחתול יש 4 רגליים', per: 4, ask: `כמה רגליים יש ל־${n} חתולים?`, u: 'רגליים' }, { one: 'למשולש יש 3 צלעות', per: 3, ask: `כמה צלעות יש ל־${n} משולשים?`, u: 'צלעות' },
      { one: 'לחיפושית יש 6 רגליים', per: 6, ask: `כמה רגליים יש ל־${n} חיפושיות?`, u: 'רגליים' }]);
    return q({ prompt: `${fct.one}. ${fct.ask}`, answer: n * fct.per, hint: `אותו מספר חוזר ${n} פעמים.`, solution: `${fct.per} חוזר ${n} פעמים, לכן כופלים: ${M(`${n} × ${fct.per} = ${n * fct.per}`)}. התשובה: ${n * fct.per} ${fct.u}.` });
  });

  reg('word', 24, 'add', () => {
    const [a, b] = addPair(chance(.6)), [k1, k2] = two(), item = pick(ITEMS), sum = a + b;
    const text = pick([
      `בספרייה היו ${a} ספרים. קנו לספרייה עוד ${b} ספרים. כמה ספרים יש עכשיו בספרייה?`,
      `ביום ראשון ביקרו בגן החיות ${a} ילדים, וביום שני ביקרו בו ${b} ילדים. כמה ילדים ביקרו בגן החיות בשני הימים יחד?`,
      `${k1.n} ${k1.f ? 'אספה' : 'אסף'} ${a} ${item}, ו${k2.n} ${k2.f ? 'אספה' : 'אסף'} ${b} ${item}. כמה ${item} יש ${k1.f && k2.f ? 'לשתיהן' : 'לשניהם'} יחד?`,
      `ל${k1.n} יש ${a} ${item}. ל${k2.n} יש ${b} ${item} יותר מאשר ל${k1.n}. כמה ${item} יש ל${k2.n}?`,
      `בבית הספר לומדים ${a} בנים ו־${b} בנות. כמה תלמידים לומדים בבית הספר?`,
      `במסלול הטיול הלכו בבוקר ${a} מטרים ואחר הצהריים עוד ${b} מטרים. כמה מטרים הלכו בסך הכול?`]);
    return q({ prompt: text, answer: sum, hint: 'הכמויות מצטרפות זו לזו — איזו פעולה מתאימה?', solution: `<p>מצרפים את שתי הכמויות, לכן מחברים: ${M(`${a} + ${b} = ${sum}`)}.</p>` + solveAdd(a, b), meta: { calc: [a, '+', b] } });
  });

  reg('word', 7, 'sub', () => {
    const [a, b] = subPair(chance(.6), false), k = pick(KIDS), [k1, k2] = two(), item = pick(ITEMS);
    const text = pick([
      `במאפייה אפו ${a} לחמניות. עד הצהריים מכרו ${b} לחמניות. כמה לחמניות נשארו?`,
      `בספר יש ${a} עמודים. ${k.n} כבר ${k.f ? 'קראה' : 'קרא'} ${b} עמודים. כמה עמודים נשארו ${k.f ? 'לה' : 'לו'} לקרוא?`,
      `ל${k1.n} יש ${a} ${item} ול${k2.n} יש ${b} ${item}. בכמה ${item} יש ל${k1.n} יותר?`]);
    return q({ prompt: text, answer: a - b, hint: 'מחפשים כמה נשאר או מה ההפרש — איזו פעולה מתאימה?', solution: `<p>מחפשים כמה נשאר (או את ההפרש), לכן מחסרים: ${M(`${a} − ${b} = ${a - b}`)}.</p>` + solveSub(a, b), meta: { calc: [a, '−', b] } });
  });

  reg('word', 7, 'div', () => {
    const n = ri(2, 9), per = ri(2, 9), total = n * per, k = pick(KIDS), v = ri(0, 2);
    if (v === 0) { const p = pick(PACKS); return q({ prompt: `מחלקים ${total} ${p.items} שווה בשווה ל־${n} ${p.pl}. כמה ${p.items} יהיו בכל ${p.sg}?`, answer: per, hint: 'מחלקים שווה בשווה — איזו פעולה מתאימה?', solution: `מחלקים לקבוצות שוות: ${M(`${total} ÷ ${n} = ${per}`)}, כי ${M(`${n} × ${per} = ${total}`)}.` }); }
    if (v === 1) return q({ prompt: `${k.n} ${k.f ? 'חילקה' : 'חילק'} ${total} סוכריות שווה בשווה בין ${n} חברים. כמה סוכריות קיבל כל חבר?`, answer: per, hint: 'מחלקים שווה בשווה — איזו פעולה מתאימה?', solution: `מחלקים שווה בשווה: ${M(`${total} ÷ ${n} = ${per}`)}, כי ${M(`${n} × ${per} = ${total}`)}.` });
    const p = pick(THINGS);
    return q({ prompt: `יש ${total} ${p.items}. שמים ${per} ${p.items} בכל ${p.sg}. כמה ${p.pl} צריך?`, answer: n, hint: `כמה פעמים נכנס ${per} ב־${total}?`, solution: `בודקים כמה פעמים נכנס ${M(per)} ב־${M(total)}: ${M(`${total} ÷ ${per} = ${n}`)}.` });
  });

  reg('word', 9, 'twoAdd', () => {
    const p = pick(PACKS), n = ri(2, 8), per = ri(2, 9), extra = ri(2, 9), all = n * per, ans = all + extra;
    const text = p.sg === 'קבוצה' ? `בחצר עומדות ${n} קבוצות, ובכל קבוצה ${per} ילדים. עוד ${extra} ילדים משחקים בצד. כמה ילדים יש בחצר?`
      : p.sg === 'שורה' ? `באולם ${n} שורות, ובכל שורה ${per} כיסאות. הוסיפו לאולם עוד ${extra} כיסאות. כמה כיסאות יש באולם?`
        : `בחדר יש ${n} ${p.pl}, ובכל ${p.sg} ${per} ${p.items}. על השולחן יש עוד ${extra} ${p.items}. כמה ${p.items} יש בחדר בסך הכול?`;
    return q({ prompt: text, answer: ans, hint: 'זו בעיה של שני שלבים: קודם מוצאים כמה יש בקבוצות השוות, ואחר כך מוסיפים.', solution: steps([`<b>שלב 1 — כפל:</b> ${M(`${n} × ${per} = ${all}`)}.`, `<b>שלב 2 — חיבור:</b> ${M(`${all} + ${extra} = ${ans}`)}.`]) + `<p>התשובה: ${ans} ${p.items}.</p>` });
  });
  reg('word', 4, 'twoSub', () => {
    const p = pick(THINGS), n = ri(2, 8), per = ri(3, 9), all = n * per, out = ri(2, Math.min(15, all - 2));
    return q({ prompt: `יש ${n} ${p.pl}, ובכל ${p.sg} ${per} ${p.items}. לקחו ${out} ${p.items}. כמה ${p.items} נשארו?`, answer: all - out, hint: 'קודם מוצאים כמה היו בסך הכול, ורק אחר כך מחסרים את מה שלקחו.', solution: steps([`<b>שלב 1 — כפל:</b> ${M(`${n} × ${per} = ${all}`)}.`, `<b>שלב 2 — חיסור:</b> ${M(`${all} − ${out} = ${all - out}`)}.`]) + `<p>התשובה: ${all - out} ${p.items}.</p>` });
  });
  reg('word', 4, 'twoShop', () => {
    const k = pick(KIDS), n1b = ri(2, 5), p1 = ri(3, 9), n2 = ri(2, 5), p2 = ri(2, 8), s1 = n1b * p1, s2 = n2 * p2;
    return q({ prompt: `${k.n} ${k.f ? 'קנתה' : 'קנה'} ${n1b} מחברות ב־${p1} שקלים כל אחת, ו־${n2} עטים ב־${p2} שקלים כל אחד. כמה שקלים ${k.f ? 'שילמה' : 'שילם'} ${k.n} בסך הכול?`, answer: s1 + s2, hint: 'חשבו כמה עלו המחברות, כמה עלו העטים — ואז חברו.', solution: steps([`<b>המחברות:</b> ${M(`${n1b} × ${p1} = ${s1}`)} שקלים.`, `<b>העטים:</b> ${M(`${n2} × ${p2} = ${s2}`)} שקלים.`, `<b>יחד:</b> ${M(`${s1} + ${s2} = ${s1 + s2}`)} שקלים.`]) });
  });
  reg('word', 5, 'twoBags', () => {
    const r = ri(2, 5), g = ri(1, 4), n = ri(2, 9), each = r + g;
    return q({ prompt: `בכל שקית יש ${r} תפוחים אדומים ${g === 1 ? 'ותפוח ירוק אחד' : `ו־${g} תפוחים ירוקים`}. כמה תפוחים יש ב־${n} שקיות?`, answer: n * each, hint: 'קודם מצאו כמה תפוחים יש בשקית אחת.', solution: steps([`<b>שלב 1 — בשקית אחת:</b> ${M(`${r} + ${g} = ${each}`)} תפוחים.`, `<b>שלב 2 — ב־${n} שקיות:</b> ${M(`${n} × ${each} = ${n * each}`)}.`]) + `<p>התשובה: ${n * each} תפוחים.</p>` });
  });

  reg('word', 10, 'choose', () => {
    const type = pick(['mul', 'mul', 'add', 'sub', 'div']), k = pick(KIDS), item = pick(ITEMS), p = pick(PACKS);
    let x, y, text, sign, why;
    if (type === 'mul') { x = ri(3, 9); y = ri(2, x - 1); text = `יש ${x} ${p.pl}. בכל ${p.sg} יש ${y} ${p.items}. כמה ${p.items} יש בסך הכול?`; sign = '×'; why = 'יש קבוצות שוות ורוצים לדעת כמה יש בסך הכול — כופלים.'; }
    else if (type === 'add') { x = ri(12, 40); y = ri(3, 11); text = `ל${k.n} היו ${x} ${item}. ${k.f ? 'היא קיבלה' : 'הוא קיבל'} עוד ${y} ${item}. כמה ${item} יש ${k.f ? 'לה' : 'לו'} עכשיו?`; sign = '+'; why = 'הכמות גדלה — מוסיפים, ולכן מחברים.'; }
    else if (type === 'sub') { x = ri(12, 40); y = ri(3, 11); text = `ל${k.n} היו ${x} ${item}. ${k.f ? 'היא נתנה' : 'הוא נתן'} ${y} ${item} לחבר. כמה ${item} נשארו ${k.f ? 'לה' : 'לו'}?`; sign = '−'; why = 'הכמות קטנה ושואלים כמה נשאר — מחסרים.'; }
    else { y = ri(2, 6); x = y * ri(2, 9); text = `מחלקים ${x} ${p.items} שווה בשווה ל־${y} ${p.pl}. כמה ${p.items} יהיו בכל ${p.sg}?`; sign = '÷'; why = 'מחלקים לקבוצות שוות — זה חילוק.'; }
    const all = ['+', '−', '×', '÷'].map(s => `${x} ${s} ${y}`);
    return q({ prompt: `${text}<br><b>איזה תרגיל מתאים לסיפור?</b>`, options: mopts(all), answer: `${x} ${sign} ${y}`, hint: 'חשבו מה קורה בסיפור: מוסיפים? מורידים? קבוצות שוות? מחלקים?', solution: `${why} התרגיל המתאים: ${M(`${x} ${sign} ${y}`)}.` });
  });

  /* ================================================================== 6. קריאת דיאגרמה וניתוח נתונים */
  const SURVEYS = [
    { type: 'vote', title: 'הפרי האהוב על ילדי השכבה', cats: ['תפוח', 'בננה', 'ענבים', 'אבטיח', 'תות'], most: 'איזה פרי נבחר על ידי הכי הרבה ילדים?', least: 'איזה פרי נבחר על ידי הכי מעט ילדים?', things: 'פירות', head: 'פרי' },
    { type: 'vote', title: 'חיית המחמד האהובה על ילדי השכבה', cats: ['כלב', 'חתול', 'דג', 'תוכי', 'ארנב'], most: 'איזו חיה נבחרה על ידי הכי הרבה ילדים?', least: 'איזו חיה נבחרה על ידי הכי מעט ילדים?', things: 'חיות', head: 'חיה' },
    { type: 'vote', title: 'החוג האהוב על ילדי השכבה', cats: ['כדורגל', 'שחייה', 'ריקוד', 'ציור', 'שחמט'], most: 'איזה חוג נבחר על ידי הכי הרבה ילדים?', least: 'איזה חוג נבחר על ידי הכי מעט ילדים?', things: 'חוגים', head: 'חוג' },
    { type: 'vote', title: 'הצבע האהוב על ילדי השכבה', cats: ['אדום', 'כחול', 'ירוק', 'צהוב', 'סגול'], most: 'איזה צבע נבחר על ידי הכי הרבה ילדים?', least: 'איזה צבע נבחר על ידי הכי מעט ילדים?', things: 'צבעים', head: 'צבע' },
    { type: 'books', title: 'ספרים שקראו בכל כיתה החודש', cats: ['ג׳1', 'ג׳2', 'ג׳3', 'ג׳4'], most: 'באיזו כיתה קראו הכי הרבה ספרים?', least: 'באיזו כיתה קראו הכי מעט ספרים?', head: 'כיתה' },
    { type: 'sales', title: 'כוסות לימונדה שנמכרו ביריד', cats: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'], most: 'באיזה יום נמכרו הכי הרבה כוסות?', least: 'באיזה יום נמכרו הכי מעט כוסות?', head: 'יום' }];
  const PH = {
    vote: { unit: 'ילדים', axis: 'מספר הילדים', name: c => c, one: c => `כמה ילדים בחרו ב${c}?`, more: (a, b) => `בכמה ילדים יותר בחרו ב${a} מאשר ב${b}?`, sum: (a, b) => `כמה ילדים בסך הכול בחרו ב${a} או ב${b}?`, all: 'כמה ילדים השתתפו בסקר?', above: (s, t) => `כמה ${s.things} נבחרו על ידי יותר מ־${t} ילדים?`, stmt: (a, b) => `יותר ילדים בחרו ב${a} מאשר ב${b}.` },
    books: { unit: 'ספרים', axis: 'מספר הספרים', name: c => `כיתה ${c}`, one: c => `כמה ספרים קראו בכיתה ${c}?`, more: (a, b) => `בכמה ספרים יותר קראו בכיתה ${a} מאשר בכיתה ${b}?`, sum: (a, b) => `כמה ספרים קראו בכיתה ${a} ובכיתה ${b} יחד?`, all: 'כמה ספרים קראו בכל הכיתות יחד?', above: (s, t) => `בכמה כיתות קראו יותר מ־${t} ספרים?`, stmt: (a, b) => `בכיתה ${a} קראו יותר ספרים מאשר בכיתה ${b}.` },
    sales: { unit: 'כוסות', axis: 'מספר הכוסות', name: c => `יום ${c}`, one: c => `כמה כוסות נמכרו ביום ${c}?`, more: (a, b) => `בכמה כוסות יותר נמכרו ביום ${a} מאשר ביום ${b}?`, sum: (a, b) => `כמה כוסות נמכרו ביום ${a} וביום ${b} יחד?`, all: 'כמה כוסות נמכרו בכל הימים יחד?', above: (s, t) => `בכמה ימים נמכרו יותר מ־${t} כוסות?`, stmt: (a, b) => `ביום ${a} נמכרו יותר כוסות מאשר ביום ${b}.` } };

  function dataSet(force, ok) {
    for (let t = 0; t < 400; t++) {
      const s = pick(SURVEYS), ph = PH[s.type], count = s.cats.length > 4 && chance(.55) ? 4 : s.cats.length;
      const cats = s.type === 'vote' ? shuffle(s.cats).slice(0, count) : s.cats.slice(0, count);
      const show = force || weighted([[55, 'bars'], [30, 'picto'], [15, 'table']]);
      let values, step = 1, key = 1, counts = null;
      if (show === 'bars') { step = pick([1, 2, 2, 5, 10]); values = cats.map(() => ri(1, 8) * step); if (step === 2 || step === 10) values = values.map(v => chance(.22) ? v + step / 2 : v); }
      else if (show === 'picto') { key = pick([2, 2, 5, 10]); counts = cats.map(() => ri(1, 7)); values = counts.map(c => c * key); }
      else values = cats.map(() => ri(6, 48));
      const d = { s, ph, cats, values, show, step, key, counts };
      if (ok && !ok(d)) continue;
      d.visual = `<figure class="chart"><figcaption>${s.title}</figcaption>` + (show === 'bars' ? `<div class="axis-name">${ph.axis}</div>${barsSvg(cats, values, step)}` : show === 'picto' ? pictoHtml(cats, counts, key, ph.unit) : tableHtml([s.head, ph.axis], cats, values)) + '</figure>';
      d.hint = show === 'bars' ? 'בדקו בכמה קופץ הציר בין קו לקו, ועד איזה גובה מגיעה כל עמודה.' : show === 'picto' ? 'בדקו במקרא כמה שווה כל סמל, וכפלו במספר הסמלים.' : 'מצאו בטבלה את השורה המתאימה.';
      /** How the value is read from this kind of display. */
      d.read = i => {
        const name = ph.name(cats[i]), v = values[i];
        if (show === 'picto') return `${name}: ${counts[i] === 1 ? 'סמל אחד' : `${counts[i]} סמלים`}, וכל סמל שווה ${key} — ${M(`${counts[i]} × ${key} = ${v}`)}.`;
        if (show === 'table') return `${name}: בטבלה כתוב ${M(v)}.`;
        return v % step ? `${name}: העמודה נגמרת באמצע בין ${M(v - step / 2)} ל־${M(v + step / 2)}, כלומר ${M(v)}.` : `${name}: העמודה מגיעה עד ${M(v)}.`;
      };
      return d;
    }
    return null;
  }
  const twoIdx = n => { const i = ri(0, n - 1); let j; do { j = ri(0, n - 1); } while (j === i); return [i, j]; };
  const dataQ = (d, o) => q(Object.assign({ visual: d.visual, hint: d.hint }, o));

  reg('data', 16, 'read', () => { const d = dataSet(); if (!d) return null; const i = ri(0, d.cats.length - 1); return dataQ(d, { prompt: d.ph.one(d.cats[i]), answer: d.values[i], solution: d.read(i), meta: { values: d.values } }); });
  reg('data', 18, 'more', () => {
    const d = dataSet(); if (!d) return null; let [i, j] = twoIdx(d.cats.length);
    if (d.values[i] === d.values[j]) return null;
    if (d.values[i] < d.values[j]) [i, j] = [j, i];
    return dataQ(d, { prompt: d.ph.more(d.cats[i], d.cats[j]), answer: d.values[i] - d.values[j], hint: d.hint + ' ״בכמה יותר״ — מחסרים.', solution: steps([d.read(i), d.read(j), `<b>ההפרש:</b> ${M(`${d.values[i]} − ${d.values[j]} = ${d.values[i] - d.values[j]}`)}.`]) });
  });
  reg('data', 14, 'sum', () => {
    const d = dataSet(); if (!d) return null; const [i, j] = twoIdx(d.cats.length);
    return dataQ(d, { prompt: d.ph.sum(d.cats[i], d.cats[j]), answer: d.values[i] + d.values[j], hint: d.hint + ' ״יחד״ ו״בסך הכול״ — מחברים.', solution: steps([d.read(i), d.read(j), `<b>יחד:</b> ${M(`${d.values[i]} + ${d.values[j]} = ${d.values[i] + d.values[j]}`)}.`]) });
  });
  reg('data', 10, 'all', () => {
    const d = dataSet(null, x => x.values.reduce((a, b) => a + b, 0) <= 400); if (!d) return null; const total = d.values.reduce((a, b) => a + b, 0);
    return dataQ(d, { prompt: d.ph.all, answer: total, hint: d.hint + ' אחר כך חברו את כל הנתונים.', solution: steps([...d.cats.map((_, i) => d.read(i)), `<b>בסך הכול:</b> ${M(`${d.values.join(' + ')} = ${total}`)}.`]) });
  });
  reg('data', 14, 'extreme', () => {
    const most = chance(.6), d = dataSet(null, x => { const m = most ? Math.max(...x.values) : Math.min(...x.values); return x.values.filter(v => v === m).length === 1; }); if (!d) return null;
    const m = most ? Math.max(...d.values) : Math.min(...d.values), i = d.values.indexOf(m);
    return dataQ(d, { prompt: most ? d.s.most : d.s.least, options: d.cats, answer: d.cats[i], hint: d.show === 'bars' ? `חפשו את העמודה ${most ? 'הגבוהה' : 'הנמוכה'} ביותר.` : d.show === 'picto' ? `חפשו את השורה עם ${most ? 'הכי הרבה' : 'הכי מעט'} סמלים.` : `חפשו בטבלה את המספר ${most ? 'הגדול' : 'הקטן'} ביותר.`, solution: `הנתון ${most ? 'הגדול' : 'הקטן'} ביותר הוא ${M(m)}. ${d.read(i)}`, meta: { values: d.values, most } });
  });
  reg('data', 10, 'above', () => {
    const d = dataSet(null, x => new Set(x.values).size >= 3); if (!d) return null;
    const sorted = [...new Set(d.values)].sort((a, b) => a - b), k = ri(0, sorted.length - 2), t = Math.floor((sorted[k] + sorted[k + 1]) / 2);
    if (d.values.includes(t)) return null;
    const hit = d.cats.filter((_, i) => d.values[i] > t);
    return dataQ(d, { prompt: d.ph.above(d.s, t), answer: hit.length, hint: `בדקו כל נתון: האם הוא גדול מ־${t}?`, solution: `גדולים מ־${M(t)}: ${hit.map(c => `${d.ph.name(c)} (${M(d.values[d.cats.indexOf(c)])})`).join(', ')}. סך הכול ${hit.length}.`, meta: { values: d.values, above: t } });
  });
  reg('data', 10, 'stmt', () => {
    const d = dataSet(); if (!d) return null; const [i, j] = twoIdx(d.cats.length);
    if (d.values[i] === d.values[j]) return null;
    const ok = d.values[i] > d.values[j];
    return dataQ(d, { prompt: `נכון או לא נכון?<br><b>${d.ph.stmt(d.cats[i], d.cats[j])}</b>`, options: TRUE_FALSE, answer: ok ? 'נכון' : 'לא נכון', solution: steps([d.read(i), d.read(j)]) + `<p>${M(d.values[i])} ${ok ? 'גדול' : 'קטן'} מ־${M(d.values[j])}, לכן המשפט ${ok ? 'נכון' : 'לא נכון'}.</p>` });
  });
  reg('data', 8, 'symbols', () => {
    const d = dataSet('picto'); if (!d) return null; const n = ri(3, 9), v = n * d.key;
    return q({ prompt: `בפיקטוגרמה כל סמל מייצג ${d.key} ${d.ph.unit}. כמה סמלים צריך לצייר כדי להציג ${v} ${d.ph.unit}?`, answer: n, hint: `כמה פעמים נכנס ${d.key} ב־${v}?`, solution: `מחלקים את הכמות בערך של סמל אחד: ${M(`${v} ÷ ${d.key} = ${n}`)} סמלים.` });
  });

  /* ================================================================== 7. זוויות */
  const ANG = { acute: 'חדה', right: 'ישרה', obtuse: 'קהה', straight: 'שטוחה' };
  const A4 = ['חדה', 'ישרה', 'קהה', 'שטוחה'], A3 = ['חדה', 'ישרה', 'קהה'];
  const angDeg = t => t === 'acute' ? ri(5, 14) * 5 : t === 'right' ? 90 : t === 'obtuse' ? ri(22, 32) * 5 : 180;
  const ANG_WHY = {
    acute: 'הזווית סגורה יותר מפינה של דף: היא קטנה מזווית ישרה, ולכן היא <b>זווית חדה</b>.',
    right: 'הזווית בדיוק כמו פינה של דף — זו <b>זווית ישרה</b>.',
    obtuse: 'הזווית פתוחה יותר מפינה של דף: היא גדולה מזווית ישרה, ולכן היא <b>זווית קהה</b>.',
    straight: 'שתי השוקיים יוצרות יחד קו ישר אחד — זו <b>זווית שטוחה</b>.' };
  const ANG_HINT = 'השוו לפינה של דף: האם הזווית קטנה ממנה, שווה לה או גדולה ממנה?';
  const picOpts = pics => pics.map((html, i) => ({ v: LETTERS[i], html, pic: true }));

  reg('angles', 26, 'type', () => {
    const t = weighted([[32, 'acute'], [26, 'right'], [32, 'obtuse'], [10, 'straight']]);
    return q({ prompt: 'איזו זווית רואים בציור?', visual: angleSvg(angDeg(t), { square: chance(.6) }), options: A4, answer: ANG[t], hint: ANG_HINT, solution: ANG_WHY[t], meta: { angle: t, deg: KEEP.deg, rot: KEEP.rot } });
  });

  reg('angles', 14, 'pick', () => {
    const target = pick(['acute', 'right', 'obtuse']), others = ['acute', 'right', 'obtuse', 'straight'].filter(x => x !== target);
    const types = shuffle([target, ...(chance(.5) ? others : shuffle(others).slice(0, 2))]);
    const i = types.indexOf(target);
    return q({ prompt: `איזו מהזוויות היא זווית <b>${ANG[target]}</b>?`, options: picOpts(types.map(t => angleSvg(angDeg(t), { W: 150, H: 120, len1: 50, len2: 50 }))), answer: LETTERS[i], hint: ANG_HINT, solution: `זווית ${LETTERS[i]}. ${ANG_WHY[target]}`, meta: { types, target } });
  });

  reg('angles', 12, 'compare', () => {
    const n = chance(.35) ? 3 : 2, bigger = chance(.6); let degs;
    for (let t = 0; t < 200; t++) { degs = Array.from({ length: n }, () => ri(4, 31) * 5); const s = [...degs].sort((x, y) => x - y); if (s.every((d, i) => i === 0 || d - s[i - 1] >= 25)) break; degs = null; }
    if (!degs) return null;
    const lo = Math.min(...degs), hi = Math.max(...degs), i = degs.indexOf(bigger ? hi : lo);
    // the widest angle gets the shortest arms: the size is the opening, not the length
    const pics = degs.map(d => { const len = 32 + Math.round((hi - d) / (hi - lo) * 22); return angleSvg(d, { W: 150, H: 120, len1: len, len2: len + ri(-3, 3) }); });
    return q({ prompt: `איזו זווית ${bigger ? 'הגדולה' : 'הקטנה'} ביותר?`, options: picOpts(pics), answer: LETTERS[i], hint: 'משווים את מידת הפתיחה בין השוקיים — לא את האורך שלהן.', solution: `זווית ${LETTERS[i]} — היא ${bigger ? 'הפתוחה' : 'הסגורה'} ביותר. שימו לב: אורך השוקיים לא קובע את גודל הזווית, רק מידת הפתיחה.`, meta: { degs, bigger } });
  });

  reg('angles', 10, 'clock', () => {
    const h = ri(1, 11), d = Math.min(h, 12 - h) * 30, t = d < 90 ? 'acute' : d === 90 ? 'right' : d === 180 ? 'straight' : 'obtuse';
    return q({ prompt: `איזו זווית יוצרים מחוגי השעון בשעה ${M(`${h}:00`)}?`, visual: clockSvg(h), options: A4, answer: ANG[t], hint: 'דמיינו פינה של דף בין שני המחוגים.', solution: `בשעה ${M(`${h}:00`)} המחוג הארוך מצביע על 12 והמחוג הקצר על ${h}. ${ANG_WHY[t]}`, meta: { angle: t } });
  });

  const ANGLE_FACTS = [
    () => q({ prompt: 'איך נקראת זווית שקטנה מזווית ישרה?', options: A4, answer: 'חדה', hint: 'היא סגורה יותר מפינה של דף.', solution: 'זווית שקטנה מזווית ישרה נקראת <b>זווית חדה</b>.' }),
    () => q({ prompt: 'איך נקראת זווית שגדולה מזווית ישרה, אבל עדיין אינה קו ישר?', options: A4, answer: 'קהה', hint: 'היא פתוחה יותר מפינה של דף.', solution: 'זווית שגדולה מזווית ישרה (וקטנה מזווית שטוחה) נקראת <b>זווית קהה</b>.' }),
    () => q({ prompt: 'איזו זווית יש בפינה של דף מחברת?', options: A4, answer: 'ישרה', hint: 'בפינת הדף משתמשים כדי לבדוק זוויות אחרות.', solution: 'בפינה של דף יש <b>זווית ישרה</b>. בעזרתה בודקים אם זווית אחרת חדה או קהה.' }),
    () => q({ prompt: 'כמה שוקיים יש לזווית?', visual: angleSvg(pick([40, 60, 120])), answer: 2, hint: 'השוקיים הן הקווים שיוצרים את הזווית.', solution: 'לכל זווית יש <b>שתי שוקיים</b>, והן יוצאות מקודקוד אחד.' }),
    () => q({ prompt: 'כמה קודקודים יש לזווית?', visual: angleSvg(pick([40, 60, 120])), answer: 1, hint: 'הקודקוד הוא הנקודה שבה נפגשות השוקיים.', solution: 'לכל זווית יש <b>קודקוד אחד</b> — הנקודה שממנה יוצאות שתי השוקיים.' }),
    () => q({ prompt: 'איך נקראת הנקודה שבה נפגשות שתי השוקיים של הזווית?', options: shuffle(['קודקוד', 'צלע', 'אמצע']), answer: 'קודקוד', hint: 'גם למצולע יש נקודות כאלה, בפינות.', solution: 'נקודת המפגש של שתי השוקיים נקראת <b>קודקוד</b> הזווית.' }),
    () => q({ prompt: 'איך נקראים שני הקווים שיוצרים את הזווית?', options: shuffle(['שוקיים', 'קודקודים', 'גורמים']), answer: 'שוקיים', hint: 'הם יוצאים מהקודקוד.', solution: 'שני הקווים שיוצאים מהקודקוד נקראים <b>שוקי הזווית</b>.' }),
    () => q({ prompt: 'מאריכים את שתי השוקיים של זווית. מה קורה לגודל הזווית?', options: ['הזווית גדלה', 'הזווית קטנה', 'הזווית לא משתנה'], answer: 'הזווית לא משתנה', long: true, hint: 'מה קובע את גודל הזווית — האורך או הפתיחה?', solution: 'גודל הזווית נקבע רק לפי <b>מידת הפתיחה</b> בין השוקיים. אורך השוקיים לא משנה אותו.' }),
    () => q({ prompt: 'איזו זווית הגדולה ביותר?', options: ['זווית חדה', 'זווית ישרה', 'זווית קהה'], answer: 'זווית קהה', long: true, hint: 'סדרו אותן לפי מידת הפתיחה.', solution: 'זווית חדה קטנה מישרה, וזווית קהה גדולה מישרה. הסדר מהקטנה לגדולה: חדה, ישרה, קהה.' }),
    () => q({ prompt: 'איזו זווית הקטנה ביותר?', options: ['זווית חדה', 'זווית ישרה', 'זווית קהה'], answer: 'זווית חדה', long: true, hint: 'סדרו אותן לפי מידת הפתיחה.', solution: 'זווית חדה קטנה מישרה, וזווית קהה גדולה מישרה. הסדר מהקטנה לגדולה: חדה, ישרה, קהה.' }),
    () => q({ prompt: 'איך נראית זווית שטוחה?', options: shuffle(['כמו קו ישר', 'כמו פינה של דף', 'כמו חוד של עיפרון']), answer: 'כמו קו ישר', long: true, hint: 'בזווית שטוחה השוקיים פונות לכיוונים מנוגדים.', solution: 'בזווית שטוחה שתי השוקיים יוצרות יחד <b>קו ישר</b>.' }),
    () => q({ prompt: 'מה מסמן הריבוע הקטן שמצויר בפינה של הזווית?', visual: angleSvg(90), options: shuffle(['זווית ישרה', 'זווית חדה', 'זווית קהה']), answer: 'זווית ישרה', long: true, hint: 'הריבוע הקטן הוא סימן מוסכם.', solution: 'ריבוע קטן בפינה מסמן <b>זווית ישרה</b>.' }),
    () => q({ prompt: 'האם זווית עם שוקיים ארוכות תמיד גדולה מזווית עם שוקיים קצרות?', options: YES_NO, answer: 'לא', hint: 'מה קובע את גודל הזווית?', solution: 'לא. גודל הזווית נקבע לפי מידת הפתיחה, ולא לפי אורך השוקיים.' }),
    () => { const s = pick(['מלבן', 'ריבוע']); return q({ prompt: `כמה זוויות ישרות יש ב${s}?`, answer: 4, hint: 'בדקו כל פינה בעזרת פינה של דף.', solution: `ב${s} יש 4 פינות, ובכל אחת מהן <b>זווית ישרה</b> — סך הכול 4.` }); },
  ];
  reg('angles', 18, 'facts', () => pick(ANGLE_FACTS)());

  const SHAPES = [
    [[30, 30], [170, 30], [170, 120], [30, 120]], [[50, 25], [150, 25], [150, 125], [50, 125]], [[40, 30], [120, 30], [170, 120], [40, 120]],
    [[60, 30], [180, 30], [140, 120], [20, 120]], [[70, 30], [130, 30], [175, 120], [25, 120]], [[100, 15], [165, 60], [165, 130], [35, 130], [35, 60]],
    [[100, 5], [150, 80], [150, 135], [50, 135], [50, 80]], [[40, 25], [40, 125], [170, 125]], [[30, 120], [180, 120], [80, 85]],
    regularPolygon(6, 0), [[100, 35], [180, 75], [100, 115], [20, 75]], [[30, 30], [130, 30], [170, 70], [170, 125], [30, 125]], [[100, 20], [165, 125], [35, 125]]];
  const classify = ang => Math.abs(ang - 90) < 1 ? 'right' : ang < 90 ? 'acute' : 'obtuse';
  function shapeAngles(pts) { const n = pts.length; return pts.map((cur, i) => cornerAngle(pts[(i + n - 1) % n], cur, pts[(i + 1) % n])); }
  const randomShape = () => turn(pick(SHAPES), pick([0, 90, 180, 270]), chance(.5));

  reg('angles', 12, 'inShapeCount', () => {
    const pts = randomShape(), kinds = shapeAngles(pts).map(classify), t = pick(['right', 'right', 'acute', 'obtuse']), count = kinds.filter(k => k === t).length;
    const names = { right: 'ישרות', acute: 'חדות', obtuse: 'קהות' }, one = { right: 'ישרה', acute: 'חדה', obtuse: 'קהה' };
    const say = (n, k) => n === 1 ? `זווית ${one[k]} אחת` : `${n} זוויות ${names[k]}`;
    const list = ['acute', 'right', 'obtuse'].map(k => [kinds.filter(x => x === k).length, k]).filter(x => x[0]).map(x => say(x[0], x[1])).join(', ');
    return q({ prompt: `כמה זוויות <b>${names[t]}</b> יש במצולע שבציור?`, visual: polySvg(pts, { squares: true }), answer: count, hint: 'עברו על כל פינה של המצולע. זווית ישרה מסומנת בריבוע קטן.', solution: `<p>במצולע יש ${kinds.length} זוויות: ${list}. ${count === 0 ? `אין בו זוויות ${names[t]}, לכן התשובה היא 0` : `לכן יש בו ${say(count, t)}`}.</p>` + polySvg(pts, { squares: true, numbers: true }), meta: { pts, type: t } });
  });
  reg('angles', 8, 'inShapeMarked', () => {
    const pts = randomShape(), kinds = shapeAngles(pts).map(classify), i = ri(0, pts.length - 1);
    return q({ prompt: 'איזו זווית צבועה בצהוב במצולע?', visual: polySvg(pts, { mark: i }), options: A3, answer: ANG[kinds[i]], hint: ANG_HINT, solution: ANG_WHY[kinds[i]], meta: { pts, mark: i } });
  });

  /* ================================================================== 8. משולשים */
  const TRI_ANG = {
    acute: [[60, 60, 60], [70, 60, 50], [75, 55, 50], [65, 65, 50], [70, 70, 40], [72, 58, 50], [75, 65, 40]],
    right: [[90, 45, 45], [90, 60, 30], [90, 55, 35], [90, 65, 25], [90, 50, 40]],
    obtuse: [[110, 35, 35], [115, 40, 25], [130, 30, 20], [120, 35, 25], [140, 20, 20], [110, 45, 25], [125, 30, 25], [110, 40, 30], [120, 30, 30]] };
  const TRI_SIDES = {
    equi: [[4, 4, 4], [5, 5, 5], [6, 6, 6], [7, 7, 7], [8, 8, 8]],
    iso: [[5, 5, 3], [6, 6, 4], [7, 7, 4], [8, 8, 5], [5, 5, 8], [6, 6, 9], [7, 7, 10], [4, 4, 6], [9, 9, 5], [6, 6, 10]],
    scal: [[4, 5, 6], [5, 6, 8], [4, 6, 7], [5, 7, 9], [6, 8, 9], [3, 4, 5], [6, 8, 10], [5, 8, 10], [4, 7, 9], [7, 8, 10], [5, 6, 9]] };
  const TA = { acute: 'חד־זוויות', right: 'ישר־זווית', obtuse: 'קהה־זווית' }, TS = { equi: 'שווה־צלעות', iso: 'שווה־שוקיים', scal: 'שונה־צלעות' };
  const TA_LIST = ['חד־זוויות', 'ישר־זווית', 'קהה־זווית'], TS_LIST = ['שווה־צלעות', 'שווה־שוקיים', 'שונה־צלעות'];
  const TA_WHY = { acute: 'כל שלוש הזוויות חדות (קטנות מזווית ישרה)', right: 'יש זווית ישרה אחת (היא מסומנת בריבוע קטן)', obtuse: 'יש זווית קהה אחת (גדולה מזווית ישרה)' };
  const TS_WHY = { equi: 'כל שלוש הצלעות שוות', iso: 'שתי צלעות שוות, והשלישית שונה', scal: 'כל שלוש הצלעות שונות באורכן' };
  const sideKind = t => t[0] === t[1] && t[1] === t[2] ? 'equi' : t[0] === t[1] || t[1] === t[2] || t[0] === t[2] ? 'iso' : 'scal';
  /** Marks on the three sides of a triangle built from angles: equal sides share a mark. */
  function ticksFor(ang) {
    const opp = [ang[2], ang[0], ang[1]], kind = sideKind(ang); // side 0 is opposite the corner P2, and so on
    if (kind === 'equi') return [1, 1, 1];
    if (kind === 'scal') return shuffle([1, 2, 3]);
    return opp.map(a => opp.filter(x => x === a).length === 2 ? 1 : 0);
  }
  const TICK_NOTE = 'צלעות שמסומנות באותו מספר של קווים קטנים — שוות באורכן.';
  /** Triangles with room for marks on every side. */
  const ROOMY = [...TRI_ANG.acute, ...TRI_ANG.right, ...TRI_ANG.obtuse].filter(a => Math.min(...a) >= 30);

  reg('tri', 20, 'byAngles', () => {
    const k = pick(['acute', 'right', 'obtuse']), ang = shuffle(pick(TRI_ANG[k]));
    return q({ prompt: 'איזה משולש רואים בציור — לפי הזוויות שלו?', visual: triSvg(triFromAngles(...ang)), options: TA_LIST, answer: TA[k], long: true, hint: 'חפשו זווית ישרה (ריבוע קטן) או זווית שפתוחה יותר מפינה של דף.', solution: `במשולש הזה ${TA_WHY[k]}, לכן זהו משולש <b>${TA[k]}</b>.`, meta: { angles: ang, rot: KEEP.rot, flip: KEEP.flip } });
  });
  reg('tri', 14, 'bySidesLabels', () => {
    const k = pick(['equi', 'iso', 'scal']), s = shuffle(pick(TRI_SIDES[k]));
    return q({ prompt: 'איזה משולש רואים בציור — לפי הצלעות שלו?', visual: triSvg(triPoints(s[1], s[2], s[0]), { labels: s, right: false }), options: TS_LIST, answer: TS[k], long: true, hint: 'השוו בין אורכי שלוש הצלעות: כמה מהן שוות?', solution: `אורכי הצלעות: ${s[0]}, ${s[1]} ו־${s[2]} ס״מ. ${TS_WHY[k]}, לכן זהו משולש <b>${TS[k]}</b>.`, meta: { sides: s, rot: KEEP.rot, flip: KEEP.flip } });
  });
  reg('tri', 8, 'bySidesTicks', () => {
    const k = pick(['equi', 'iso', 'scal']), ang = shuffle(pick(ROOMY.filter(a => sideKind(a) === k)));
    return q({ prompt: `איזה משולש רואים בציור — לפי הצלעות שלו?<br><small>${TICK_NOTE}</small>`, visual: triSvg(triFromAngles(...ang), { ticks: ticksFor(ang), right: false }), options: TS_LIST, answer: TS[k], long: true, hint: 'בדקו לכמה צלעות יש אותו סימון.', solution: `במשולש הזה ${TS_WHY[k]}, לכן זהו משולש <b>${TS[k]}</b>.`, meta: { angles: ang } });
  });
  reg('tri', 10, 'bySidesText', () => {
    const k = pick(['equi', 'iso', 'scal']), s = shuffle(pick(TRI_SIDES[k]));
    return q({ prompt: `אורכי הצלעות של משולש הם ${s[0]} ס״מ, ${s[1]} ס״מ ו־${s[2]} ס״מ. איזה משולש זה?`, options: TS_LIST, answer: TS[k], long: true, hint: 'כמה צלעות שוות יש במשולש?', solution: `${TS_WHY[k]}, לכן זהו משולש <b>${TS[k]}</b>.`, meta: { sides: s } });
  });
  reg('tri', 12, 'double', () => {
    const kindOf = t => `${sideKind(t)}|${Math.max(...t) === 90 ? 'right' : Math.max(...t) > 90 ? 'obtuse' : 'acute'}`, combos = [...new Set(ROOMY.map(kindOf))];
    const [sk, ak] = pick(combos).split('|'), ang = shuffle(pick(ROOMY.filter(t => kindOf(t) === `${sk}|${ak}`)));
    const text = key => { const [s, a] = key.split('|'); return `${TS[s]} ו${TA[a]}`; }, right = `${sk}|${ak}`;
    const opts = shuffle([right, ...shuffle(combos.filter(c => c !== right)).slice(0, 3)]).map(text);
    return q({ prompt: `איזה תיאור מתאים למשולש שבציור?<br><small>${TICK_NOTE}</small>`, visual: triSvg(triFromAngles(...ang), { ticks: ticksFor(ang) }), options: opts, answer: text(right), long: true, hint: 'בדקו שני דברים: קודם את הצלעות (כמה שוות?), ואחר כך את הזוויות.', solution: `לפי הצלעות: ${TS_WHY[sk]} — <b>${TS[sk]}</b>. לפי הזוויות: ${TA_WHY[ak]} — <b>${TA[ak]}</b>.`, meta: { angles: ang } });
  });
  reg('tri', 12, 'pick', () => {
    if (chance(.6)) {
      const kinds = shuffle(['acute', 'right', 'obtuse']), target = pick(kinds), i = kinds.indexOf(target), angs = kinds.map(k => shuffle(pick(TRI_ANG[k])));
      return q({ prompt: `איזה מהמשולשים הוא משולש <b>${TA[target]}</b>?`, options: picOpts(angs.map(a => triSvg(triFromAngles(...a), { W: 160, H: 130 }))), answer: LETTERS[i], hint: 'חפשו זווית ישרה (ריבוע קטן) או זווית קהה.', solution: `משולש ${LETTERS[i]}: ${TA_WHY[target]}.`, meta: { tris: angs, target } });
    }
    const kinds = shuffle(['equi', 'iso', 'scal']), target = pick(kinds), i = kinds.indexOf(target);
    const angs = kinds.map(k => shuffle(pick(ROOMY.filter(a => sideKind(a) === k))));
    return q({ prompt: `איזה מהמשולשים הוא משולש <b>${TS[target]}</b>?<br><small>${TICK_NOTE}</small>`, options: picOpts(angs.map(a => triSvg(triFromAngles(...a), { W: 160, H: 130, ticks: ticksFor(a), right: false }))), answer: LETTERS[i], hint: 'בדקו לכמה צלעות יש אותו סימון.', solution: `משולש ${LETTERS[i]}: ${TS_WHY[target]}.`, meta: { tris: angs, targetSide: target } });
  });
  const TRI_FACTS = [
    () => { const w = pick(['צלעות', 'קודקודים', 'זוויות']); return q({ prompt: `כמה ${w} יש למשולש?`, answer: 3, hint: 'השם ״משולש״ רומז על המספר.', solution: 'למשולש יש 3 צלעות, 3 קודקודים ו־3 זוויות.' }); },
    () => q({ prompt: 'איך נקרא משולש שכל שלוש הצלעות שלו שוות?', options: TS_LIST, answer: 'שווה־צלעות', long: true, hint: 'השם מתאר בדיוק את מה שיש במשולש.', solution: 'משולש שכל צלעותיו שוות נקרא <b>שווה־צלעות</b>.' }),
    () => q({ prompt: 'איך נקרא משולש שכל הצלעות שלו שונות באורכן?', options: TS_LIST, answer: 'שונה־צלעות', long: true, hint: 'השם מתאר בדיוק את מה שיש במשולש.', solution: 'משולש שכל צלעותיו שונות באורכן נקרא <b>שונה־צלעות</b>.' }),
    () => q({ prompt: 'איך נקרא משולש שיש לו שתי צלעות שוות?', options: TS_LIST, answer: 'שווה־שוקיים', long: true, hint: 'שתי הצלעות השוות נקראות שוקיים.', solution: 'משולש עם שתי צלעות שוות נקרא <b>שווה־שוקיים</b>. הצלעות השוות נקראות שוקיים.' }),
    () => q({ prompt: 'איך נקרא משולש שיש בו זווית קהה?', options: TA_LIST, answer: 'קהה־זווית', long: true, hint: 'השם נקבע לפי הזווית המיוחדת שבו.', solution: 'משולש שיש בו זווית קהה נקרא <b>קהה־זווית</b>.' }),
    () => q({ prompt: 'איך נקרא משולש שיש בו זווית ישרה?', options: TA_LIST, answer: 'ישר־זווית', long: true, hint: 'השם נקבע לפי הזווית המיוחדת שבו.', solution: 'משולש שיש בו זווית ישרה נקרא <b>ישר־זווית</b>.' }),
    () => q({ prompt: 'איך נקרא משולש שכל שלוש הזוויות שלו חדות?', options: TA_LIST, answer: 'חד־זוויות', long: true, hint: 'אין בו זווית ישרה ואין בו זווית קהה.', solution: 'משולש שכל זוויותיו חדות נקרא <b>חד־זוויות</b>.' }),
    () => q({ prompt: 'במשולש ישר־זווית יש זווית ישרה אחת. אילו זוויות הן שתי הזוויות האחרות?', options: ['חדות', 'ישרות', 'קהות'], answer: 'חדות', hint: 'במשולש יכולה להיות רק זווית אחת שאינה חדה.', solution: 'בכל משולש יש לפחות שתי זוויות חדות. במשולש ישר־זווית: זווית ישרה אחת ושתי זוויות <b>חדות</b>.' }),
    () => q({ prompt: 'כמה זוויות קהות יכולות להיות במשולש אחד?', options: ['אחת לכל היותר', 'שתיים', 'שלוש'], answer: 'אחת לכל היותר', long: true, hint: 'נסו לצייר משולש עם שתי זוויות קהות. מה קורה לצלעות?', solution: 'במשולש יכולה להיות <b>זווית קהה אחת לכל היותר</b>. עם שתי זוויות קהות הצלעות מתרחקות זו מזו והמשולש לא נסגר.' }),
    () => q({ prompt: 'האם במשולש יכולות להיות שתי זוויות ישרות?', options: YES_NO, answer: 'לא', hint: 'נסו לצייר: שתי צלעות שעומדות ישר על אותה צלע.', solution: 'לא. שתי צלעות שיוצרות זווית ישרה עם אותה צלע לא נפגשות אף פעם, ולכן המשולש לא נסגר.' }),
    () => q({ prompt: 'האם משולש יכול להיות גם שווה־שוקיים וגם ישר־זווית?', visual: triSvg(triFromAngles(90, 45, 45), { ticks: ticksFor([90, 45, 45]) }), options: YES_NO, answer: 'כן', hint: 'הסתכלו בציור: מה מסומן בו?', solution: 'כן. שתי צלעות שוות יכולות להיפגש בזווית ישרה — כמו בציור. לכל משולש יש שני שמות: לפי הצלעות ולפי הזוויות.' }),
    () => q({ prompt: 'האם משולש יכול להיות גם שווה־שוקיים וגם קהה־זווית?', visual: triSvg(triFromAngles(120, 30, 30), { ticks: ticksFor([120, 30, 30]) }), options: YES_NO, answer: 'כן', hint: 'הסתכלו בציור: מה מסומן בו?', solution: 'כן. שתי השוקיים השוות יכולות להיפגש בזווית קהה — כמו בציור.' }),
    () => q({ prompt: 'אילו זוויות יש במשולש שווה־צלעות?', options: ['שלוש זוויות חדות', 'זווית ישרה אחת', 'זווית קהה אחת'], answer: 'שלוש זוויות חדות', long: true, hint: 'במשולש שווה־צלעות גם כל הזוויות שוות זו לזו.', solution: 'במשולש שווה־צלעות כל הזוויות שוות, וכולן חדות. לכן הוא תמיד גם משולש חד־זוויות.' }),
    () => q({ prompt: 'האם משולש ישר־זווית יכול להיות גם שווה־צלעות?', options: YES_NO, answer: 'לא', hint: 'אילו זוויות יש במשולש שווה־צלעות?', solution: 'לא. במשולש שווה־צלעות כל הזוויות חדות, ולכן אין בו זווית ישרה.' }),
    () => q({ prompt: 'איך נקראות שתי הצלעות השוות במשולש שווה־שוקיים?', options: shuffle(['שוקיים', 'בסיסים', 'קודקודים']), answer: 'שוקיים', hint: 'התשובה מסתתרת בשם של המשולש.', solution: 'שתי הצלעות השוות נקראות <b>שוקיים</b>, והצלע השלישית נקראת בסיס.' }),
    () => q({ prompt: 'לפי מה קובעים אם משולש הוא שווה־שוקיים?', options: ['לפי אורכי הצלעות', 'לפי סוג הזוויות', 'לפי הצבע שלו'], answer: 'לפי אורכי הצלעות', long: true, hint: 'שוקיים הן צלעות.', solution: 'שווה־צלעות, שווה־שוקיים ושונה־צלעות — אלה השמות <b>לפי הצלעות</b>. חד־זוויות, ישר־זווית וקהה־זווית — אלה השמות לפי הזוויות.' }),
    () => q({ prompt: 'לפי מה קובעים אם משולש הוא קהה־זווית?', options: ['לפי אורכי הצלעות', 'לפי סוג הזוויות', 'לפי הגודל שלו'], answer: 'לפי סוג הזוויות', long: true, hint: 'קהה היא סוג של זווית.', solution: 'חד־זוויות, ישר־זווית וקהה־זווית — אלה השמות <b>לפי הזוויות</b>.' }),
  ];
  reg('tri', 18, 'facts', () => pick(TRI_FACTS)());
  reg('tri', 6, 'missingSide', () => {
    const s = ri(3, 12);
    if (chance(.5)) return q({ prompt: `אורך צלע אחת במשולש שווה־צלעות הוא ${s} ס״מ. מה אורך כל אחת משתי הצלעות האחרות? (בס״מ)`, answer: s, hint: 'מה מיוחד בצלעות של משולש שווה־צלעות?', solution: `במשולש שווה־צלעות כל הצלעות שוות, לכן גם שתי הצלעות האחרות הן באורך ${s} ס״מ.` });
    return q({ prompt: `במשולש שווה־שוקיים אורך שוק אחת הוא ${s} ס״מ. מה אורך השוק השנייה? (בס״מ)`, answer: s, hint: 'מה מיוחד בשתי השוקיים?', solution: `שתי השוקיים במשולש שווה־שוקיים שוות באורכן, לכן גם השוק השנייה היא באורך ${s} ס״מ.` });
  });

  /* ================================================================== 9. קודקודים ומצולעים */
  const POLY = { 3: 'משולש', 4: 'מרובע', 5: 'מחומש', 6: 'משושה', 8: 'מתומן' }, NAMED = [3, 4, 5, 6, 8];
  const POLY_RULE = 'במצולע מספר הצלעות, מספר הקודקודים ומספר הזוויות — תמיד שווים.';
  const nameOpts = n => { const o = shuffle(NAMED.filter(x => x !== n)).slice(0, 3).concat(n).sort((a, b) => a - b); return o.map(x => POLY[x]); };

  reg('poly', 22, 'count', () => {
    const n = ri(3, 8), pts = randomPolygon(n), w = pick(['צלעות', 'צלעות', 'קודקודים', 'קודקודים', 'זוויות']);
    return q({ prompt: `כמה ${w} יש למצולע שבציור?`, visual: polySvg(pts), answer: n, hint: w === 'צלעות' ? 'סמנו נקודת התחלה וספרו את הצלעות אחת־אחת, עד שחוזרים אליה.' : 'סמנו פינה אחת וספרו את כל הפינות, עד שחוזרים אליה.', solution: `<p>סופרים פינה אחרי פינה: ${n}. ${POLY_RULE}</p>` + polySvg(pts, { numbers: true }), meta: { pts } });
  });
  reg('poly', 14, 'namePic', () => {
    const n = pick(NAMED), pts = randomPolygon(n);
    return q({ prompt: 'איך נקרא המצולע שבציור?', visual: polySvg(pts), options: nameOpts(n), answer: POLY[n], hint: 'ספרו כמה צלעות יש למצולע.', solution: `<p>למצולע יש ${n} צלעות, לכן הוא <b>${POLY[n]}</b>.</p>` + polySvg(pts, { numbers: true }), meta: { pts } });
  });
  reg('poly', 13, 'nameText', () => {
    const n = pick(NAMED), v = ri(0, 3);
    if (v === 0) return q({ prompt: `איך נקרא מצולע שיש לו ${n} צלעות?`, options: nameOpts(n), answer: POLY[n], hint: 'השם של המצולע רומז על מספר הצלעות שלו.', solution: `מצולע עם ${n} צלעות נקרא <b>${POLY[n]}</b>.` });
    if (v === 1) { const w = pick(['צלעות', 'קודקודים', 'זוויות']); return q({ prompt: `כמה ${w} יש ל${POLY[n]}?`, answer: n, hint: POLY_RULE, solution: `ל${POLY[n]} יש ${n} צלעות, ${n} קודקודים ו־${n} זוויות.` }); }
    if (v === 2) { const m = ri(3, 10), [from, to] = shuffle(['צלעות', 'קודקודים']); return q({ prompt: `למצולע יש ${m} ${from}. כמה ${to} יש לו?`, answer: m, hint: POLY_RULE, solution: `${POLY_RULE} לכן יש לו ${m} ${to}.` }); }
    let m; do { m = pick(NAMED); } while (m === n);
    const w = pick(['צלעות', 'קודקודים']);
    return q({ prompt: `כמה ${w} יש ל${POLY[n]} ול${POLY[m]} יחד?`, answer: n + m, hint: `כמה ${w} יש לכל אחד מהם?`, solution: `ל${POLY[n]} ${n} ${w} ול${POLY[m]} ${m} ${w}. יחד: ${M(`${n} + ${m} = ${n + m}`)}.` });
  });
  reg('poly', 10, 'isPoly', () => {
    const yes = chance(.45), kind = pick(Object.keys(NOT_POLY)), pts = randomPolygon(ri(3, 7));
    return q({ prompt: 'האם הצורה שבציור היא מצולע?', visual: yes ? polySvg(pts) : notPolySvg(kind), options: YES_NO, answer: yes ? 'כן' : 'לא', hint: 'מצולע הוא צורה סגורה שכל הצלעות שלה קווים ישרים.', solution: yes ? 'כן. הצורה סגורה וכל הצלעות שלה קווים ישרים — זה מצולע.' : `לא. ${NOT_POLY[kind][1]}`, meta: { isPoly: yes } });
  });
  reg('poly', 10, 'pickPoly', () => {
    const findNot = chance(.55), kinds = shuffle(Object.keys(NOT_POLY));
    const items = findNot ? [{ no: kinds[0] }, { n: 3 }, { n: ri(4, 5) }, { n: ri(6, 7) }] : [{ n: ri(3, 6) }, { no: kinds[0] }, { no: kinds[1] }, { no: kinds[2] }];
    const list = shuffle(items), i = list.findIndex(x => findNot ? x.no : x.n), pics = list.map(x => x.no ? notPolySvg(x.no) : polySvg(randomPolygon(x.n)));
    return q({ prompt: findNot ? 'איזו צורה <b>אינה</b> מצולע?' : 'איזו צורה היא מצולע?', options: picOpts(pics), answer: LETTERS[i], hint: 'מצולע הוא צורה סגורה שכל הצלעות שלה קווים ישרים.', solution: findNot ? `צורה ${LETTERS[i]} אינה מצולע. ${NOT_POLY[list[i].no][1]}` : `צורה ${LETTERS[i]} היא מצולע: היא סגורה וכל הצלעות שלה ישרות. בשאר הצורות יש קו עקום, או שהן לא סגורות.`, meta: { list, findNot } });
  });
  reg('poly', 8, 'pickName', () => {
    const ns = shuffle([3, 4, 5, 6, 7, 8]).slice(0, 4), target = pick(ns.filter(n => POLY[n])), i = ns.indexOf(target);
    return q({ prompt: `איזו צורה היא <b>${POLY[target]}</b>?`, options: picOpts(ns.map(n => polySvg(randomPolygon(n)))), answer: LETTERS[i], hint: `ל${POLY[target]} יש ${target} צלעות. ספרו את הצלעות של כל צורה.`, solution: `צורה ${LETTERS[i]}: יש לה ${target} צלעות, ולכן היא ${POLY[target]}.`, meta: { ns, target } });
  });
  const PARA = [[60, 30], [180, 30], [140, 120], [20, 120]];
  const POLY_FACTS = [
    () => q({ prompt: 'האם עיגול הוא מצולע?', visual: notPolySvg('circle'), options: YES_NO, answer: 'לא', hint: 'האם לעיגול יש צלעות ישרות וקודקודים?', solution: 'לא. מצולע בנוי רק מקווים ישרים, ולעיגול אין צלעות ישרות ואין קודקודים.' }),
    () => q({ prompt: 'איך נקראת הנקודה שבה נפגשות שתי צלעות של מצולע?', options: shuffle(['קודקוד', 'צלע', 'שוק']), answer: 'קודקוד', hint: 'זו הפינה של המצולע.', solution: 'הנקודה שבה נפגשות שתי צלעות נקראת <b>קודקוד</b>.' }),
    () => q({ prompt: 'לאיזה מרובע יש 4 צלעות שוות ו־4 זוויות ישרות?', options: ['ריבוע', 'מלבן', 'משולש'], answer: 'ריבוע', hint: 'גם למלבן יש 4 זוויות ישרות — אבל הצלעות שלו לא תמיד כולן שוות.', solution: 'ל<b>ריבוע</b> יש 4 צלעות שוות ו־4 זוויות ישרות.' }),
    () => q({ prompt: 'האם ריבוע הוא מרובע?', options: YES_NO, answer: 'כן', hint: 'כמה צלעות יש לריבוע?', solution: 'כן. לריבוע 4 צלעות, וכל מצולע עם 4 צלעות הוא מרובע.' }),
    () => q({ prompt: 'האם לכל מרובע יש 4 זוויות ישרות?', visual: polySvg(PARA), options: YES_NO, answer: 'לא', hint: 'הסתכלו על המרובע שבציור.', solution: 'לא. במרובע שבציור יש זוויות חדות וקהות. 4 זוויות ישרות יש למלבן ולריבוע.' }),
    () => q({ prompt: 'מהו המצולע שיש לו הכי מעט צלעות?', options: ['משולש', 'מרובע', 'מחומש'], answer: 'משולש', hint: 'כמה קווים ישרים צריך לפחות כדי לסגור צורה?', solution: 'כדי לסגור צורה בקווים ישרים צריך לפחות 3 צלעות — לכן המצולע הקטן ביותר הוא ה<b>משולש</b>.' }),
    () => q({ prompt: 'מאילו קווים בנוי מצולע?', options: shuffle(['מקווים ישרים בלבד', 'מקווים עקומים בלבד', 'מקווים ישרים וגם עקומים']), answer: 'מקווים ישרים בלבד', long: true, hint: 'חשבו על משולש, ריבוע ומשושה.', solution: 'מצולע הוא צורה סגורה שבנויה <b>מקווים ישרים בלבד</b>.' }),
    () => { const [a, b] = shuffle(NAMED).slice(0, 2); return q({ prompt: 'למי יש יותר קודקודים?', options: [`ל${POLY[a]}`, `ל${POLY[b]}`], answer: `ל${POLY[a > b ? a : b]}`, hint: 'כמה קודקודים יש לכל אחד מהם?', solution: `ל${POLY[a]} יש ${a} קודקודים ול${POLY[b]} יש ${b} קודקודים.` }); },
    () => q({ prompt: 'במה מלבן וריבוע דומים?', options: shuffle(['לשניהם יש 4 זוויות ישרות', 'לשניהם יש 3 צלעות', 'לשניהם אין קודקודים']), answer: 'לשניהם יש 4 זוויות ישרות', long: true, hint: 'בדקו את הפינות שלהם בעזרת פינה של דף.', solution: 'גם למלבן וגם לריבוע יש 4 צלעות, 4 קודקודים ו־<b>4 זוויות ישרות</b>.' }),
    () => q({ prompt: 'האם צורה פתוחה, שלא נסגרת, יכולה להיות מצולע?', visual: notPolySvg('open'), options: YES_NO, answer: 'לא', hint: 'מצולע הוא צורה סגורה.', solution: 'לא. מצולע חייב להיות צורה <b>סגורה</b>.' }),
    () => q({ prompt: 'מה נכון לגבי כל מצולע?', options: shuffle(['מספר הצלעות שווה למספר הקודקודים', 'יש לו יותר צלעות מקודקודים', 'יש לו יותר קודקודים מצלעות']), answer: 'מספר הצלעות שווה למספר הקודקודים', long: true, hint: 'ספרו במשולש ובמרובע.', solution: POLY_RULE }),
    () => q({ prompt: 'במה ריבוע מיוחד לעומת מלבן רגיל?', options: shuffle(['כל 4 הצלעות שלו שוות', 'יש לו 5 קודקודים', 'אין לו זוויות ישרות']), answer: 'כל 4 הצלעות שלו שוות', long: true, hint: 'לשניהם יש 4 זוויות ישרות. מה שונה בצלעות?', solution: 'גם למלבן וגם לריבוע 4 זוויות ישרות, אבל רק בריבוע <b>כל 4 הצלעות שוות</b>.' }),
  ];
  reg('poly', 15, 'facts', () => pick(POLY_FACTS)());
  reg('poly', 8, 'rightAngles', () => {
    const pts = randomShape(), kinds = shapeAngles(pts).map(classify), count = kinds.filter(k => k === 'right').length;
    return q({ prompt: 'כמה זוויות <b>ישרות</b> יש במצולע שבציור?', visual: polySvg(pts, { squares: true }), answer: count, hint: 'זווית ישרה מסומנת בציור בריבוע קטן.', solution: count ? `כל ריבוע קטן מסמן זווית ישרה. במצולע הזה יש ${count === 1 ? 'זווית ישרה אחת' : `${count} זוויות ישרות`}.` : 'אין במצולע אף ריבוע קטן, כלומר אין בו זוויות ישרות: התשובה היא 0.', meta: { pts, type: 'right' } });
  });

  /* ================================================================== step-by-step demonstrations
     A demonstration is a list of frames { html, say }: what is on the board at this step, and the sentence that explains it.
     It is built from a small spec of plain data, so a question can carry one and a summary sheet can make a fresh one at a tap. */
  const frame = (html, say) => ({ html, say });
  const PLACES = ['אחדות', 'עשרות', 'מאות', 'אלפים'];
  const ONE_OF = ['', 'עשרת אחת', 'מאה אחת', 'אלף אחד'];
  const colName = i => `טור ה${PLACES[i]}`;
  const digitsOf = n => String(n).split('').reverse().map(Number); // ones first

  /** The column board. Arrays hold one value per column, ones first: top, bot, res (the answer so far), ov (a small number above the column),
      x (a top digit that was crossed out). hl is the column being worked on; fresh / freshOv are what appeared in this very step. */
  function colBoard(o) {
    const n = o.n, fresh = o.fresh || [], freshOv = o.freshOv || [];
    const cells = fn => { let h = ''; for (let i = n - 1; i >= 0; i--) { const [cls, v] = fn(i); h += `<span class="${cls}${o.hl === i ? ' hl' : ''}">${v === '' || v == null ? '' : v}</span>`; } return h; };
    let h = `<div class="col ${o.sign === '+' ? 'add' : 'sub'}" style="--cols:${n}" dir="ltr" data-res="${o.res.slice().reverse().join('')}">`;
    h += '<span></span>' + cells(i => ['c-lab', `<span dir="rtl">${PLACES[i]}</span>`]);
    h += '<span></span>' + cells(i => [`c-ov${freshOv.includes(i) ? ' new' : ''}`, o.ov[i]]);
    h += '<span></span>' + cells(i => [`c-d${o.x && o.x[i] ? ' x' : ''}`, o.top[i]]);
    h += `<span class="c-sign">${o.sign}</span>` + cells(i => ['c-d', o.bot[i]]);
    h += '<span class="c-rule"></span>';
    h += '<span></span>' + cells(i => [`c-d res${fresh.includes(i) ? ' new' : ''}`, o.res[i]]);
    return h + '</div>' + `<div class="calc${o.calc ? (o.bad ? ' bad' : '') : ' empty'}" dir="ltr">${o.calc || '0'}</div>`;
  }

  function demoAdd(a, b, intro) {
    const A = digitsOf(a), B = digitsOf(b), sum = a + b, n = String(sum).length;
    const st = { n, sign: '+', top: Array.from({ length: n }, (_, i) => i < A.length ? A[i] : ''), bot: Array.from({ length: n }, (_, i) => i < B.length ? B[i] : ''), res: Array(n).fill(''), ov: Array(n).fill('') };
    const snap = extra => colBoard(Object.assign({}, st, { res: st.res.slice(), ov: st.ov.slice() }, extra));
    const out = [frame(snap(), `${intro ? intro + ' ' : ''}כותבים את המספרים זה מתחת לזה: אחדות מתחת לאחדות, עשרות מתחת לעשרות. מתחילים תמיד מ${colName(0)}.`)];
    let c = 0;
    for (let i = 0; i < n; i++) {
      const parts = []; if (i < A.length) parts.push(A[i]); if (i < B.length) parts.push(B[i]);
      if (!parts.length) { st.res[i] = c; out.push(frame(snap({ hl: i, fresh: [i] }), `<b>${colName(i)}:</b> נשאר כאן רק ה־1 שהעברנו. כותבים ${M(1)} למטה.`)); c = 0; continue; }
      const s = parts.reduce((p, v) => p + v, 0) + c, alone = parts.length === 1 && !c;
      const text = alone ? String(s) : `${parts.join(' + ')}${c ? ' + 1' : ''} = ${s}`;
      const lead = `<b>${colName(i)}:</b> ${alone ? `יש כאן רק ${M(s)}.` : `${M(text)}.`}${c ? ' ה־1 הוא מה שהעברנו מהטור הקודם.' : ''}`;
      if (s >= 10) {
        out.push(frame(snap({ hl: i, calc: text }), `${lead} יצא 10 או יותר, ובטור אחד יש מקום רק לספרה אחת — צריך המרה.`));
        st.res[i] = s % 10; st.ov[i + 1] = 1;
        out.push(frame(snap({ hl: i, calc: text, fresh: [i], freshOv: [i + 1] }), `${M(s)} ${PLACES[i]} הן ${ONE_OF[i + 1] || 'אחד בטור הבא'} ו־${M(s % 10)} ${PLACES[i]}. כותבים ${M(s % 10)} ב${colName(i)}, ואת ה־1 מעבירים ל${colName(i + 1)}: כותבים אותו קטן למעלה.`));
        c = 1;
      } else {
        st.res[i] = s; c = 0;
        out.push(frame(snap({ hl: i, calc: alone ? '' : text, fresh: [i] }), `${lead} כותבים ${M(s)} למטה.`));
      }
    }
    out.push(frame(snap(), `סיימנו! ${M(`${f(a)} + ${f(b)} = ${f(sum)}`)}.`));
    return out;
  }

  function demoSub(a, b, intro) {
    const A = digitsOf(a), B = digitsOf(b), n = A.length, diff = a - b, keep = String(diff).length;
    const st = { n, sign: '−', top: A.slice(), bot: Array.from({ length: n }, (_, i) => i < B.length ? B[i] : ''), res: Array(n).fill(''), ov: Array(n).fill(''), x: Array(n).fill(false) };
    const snap = extra => colBoard(Object.assign({}, st, { res: st.res.slice(), ov: st.ov.slice(), x: st.x.slice() }, extra));
    const cur = A.slice(), left = v => v === 0 ? 'לא נשאר כלום' : v === 1 ? 'נשאר 1' : `נשארו ${v}`;
    const out = [frame(snap(), `${intro ? intro + ' ' : ''}כותבים את המספר הגדול למעלה ואת הקטן מתחתיו: אחדות מתחת לאחדות, עשרות מתחת לעשרות. מתחילים תמיד מ${colName(0)}.`)];
    for (let i = 0; i < n; i++) {
      const has = i < B.length, y = has ? B[i] : 0, after = cur[i] !== A[i] ? `אחרי ההמרה יש כאן ${M(cur[i])}. ` : '';
      if (cur[i] < y) {
        out.push(frame(snap({ hl: i, calc: `${cur[i]} − ${y}`, bad: true }), `<b>${colName(i)}:</b> ${after}מ־${M(cur[i])} אי אפשר לחסר ${M(y)}. צריך המרה.`));
        let j = i + 1; while (cur[j] === 0) j++;
        if (j > i + 1) out.push(frame(snap({ hl: i + 1 }), `ב${colName(i + 1)} יש 0 — אין ממה לקחת. לכן הולכים עוד טור שמאלה, אל ${colName(j)}.`));
        for (let k = j; k > i; k--) {
          cur[k] -= 1; cur[k - 1] += 10;
          st.x[k] = true; st.ov[k] = cur[k]; st.x[k - 1] = true; st.ov[k - 1] = cur[k - 1];
          out.push(frame(snap({ hl: k - 1, freshOv: [k, k - 1] }), `${k < j ? 'עכשיו ' : ''}לוקחים ${ONE_OF[k]} מ${colName(k)} וממירים ${k === 3 ? 'אותו' : 'אותה'} ל־10 ${PLACES[k - 1]}. ב${colName(k)} ${left(cur[k])}, וב${colName(k - 1)} יש עכשיו ${M(cur[k - 1])}.`));
        }
        const d = cur[i] - y; st.res[i] = d;
        out.push(frame(snap({ hl: i, calc: `${cur[i]} − ${y} = ${d}`, fresh: [i] }), `עכשיו אפשר לחסר: ${M(`${cur[i]} − ${y} = ${d}`)}. כותבים ${M(d)} ב${colName(i)}.`));
        continue;
      }
      const d = cur[i] - y, text = `${cur[i]} − ${y} = ${d}`, lead = `<b>${colName(i)}:</b> ${after}`;
      if (i >= keep) { out.push(frame(snap({ hl: i, calc: has ? text : '' }), has ? `${lead}${M(text)}. אפס בתחילת המספר לא כותבים.` : `<b>${colName(i)}:</b> אחרי ההמרה לא נשאר כאן כלום, לכן לא כותבים דבר.`)); continue; }
      st.res[i] = d;
      out.push(frame(snap({ hl: i, calc: has ? text : '', fresh: [i] }), has ? `${lead}${M(text)}. כותבים ${M(d)} למטה.` : `${lead}אין כאן מה לחסר, לכן ${M(d)} יורד לתשובה כמו שהוא.`));
    }
    out.push(frame(snap(), `סיימנו! ${M(`${f(a)} − ${f(b)} = ${f(diff)}`)}. בודקים בחיבור: ${M(`${f(diff)} + ${f(b)} = ${f(a)}`)}.`));
    return out;
  }

  /* --- the order of operations: the exercise is rewritten line by line */
  const OPS = { '+': (x, y) => x + y, '−': (x, y) => x - y, '×': (x, y) => x * y, '÷': (x, y) => x / y };
  const calc2 = s => { const m = String(s).match(/^(\d+) ([+−×÷]) (\d+)$/); return m ? OPS[m[2]](+m[1], +m[3]) : NaN; };
  function orderSpec(expr) {
    const strong = s => s === '×' || s === '÷'; let m;
    if ((m = expr.match(/^\((\d+ [+−×÷] \d+)\) ([+−×÷]) (\d+)$/))) return { pre: '', hot: `(${m[1]})`, inner: m[1], post: ` ${m[2]} ${m[3]}`, rule: 'brackets' };
    if ((m = expr.match(/^(\d+) ([+−×÷]) \((\d+ [+−×÷] \d+)\)$/))) return { pre: `${m[1]} ${m[2]} `, hot: `(${m[3]})`, inner: m[3], post: '', rule: 'brackets' };
    if ((m = expr.match(/^(\d+) ([+−×÷]) (\d+) ([+−×÷]) (\d+)$/))) {
      if (!strong(m[2]) && strong(m[4])) { const inner = `${m[3]} ${m[4]} ${m[5]}`; return { pre: `${m[1]} ${m[2]} `, hot: inner, inner, post: '', rule: 'priority' }; }
      const inner = `${m[1]} ${m[2]} ${m[3]}`; return { pre: '', hot: inner, inner, post: ` ${m[4]} ${m[5]}`, rule: strong(m[2]) && !strong(m[4]) ? 'priority' : 'left' };
    }
    return null;
  }
  function demoOrder(expr) {
    const s = orderSpec(expr); if (!s) return null;
    const val = calc2(s.inner), rest = `${s.pre}${val}${s.post}`, ans = calc2(rest);
    if (![val, ans].every(v => Number.isInteger(v) && v >= 0)) return null;
    const line = h => `<div class="ln">${h}</div>`, board = ls => `<div class="lines three" dir="ltr" data-res="${ans}">${ls.join('')}</div>`;
    const l1 = line(expr), l1hot = line(`${s.pre}<mark class="hot">${s.hot}</mark>${s.post}`), l2 = line(`${s.pre}<mark class="new">${val}</mark>${s.post}`), l3 = line(`= <mark class="num">${ans}</mark>`);
    const why = s.rule === 'brackets' ? `יש כאן סוגריים. קודם פותרים את מה שבתוך הסוגריים: ${M(s.inner)}.`
      : s.rule === 'priority' ? `${s.inner.includes('÷') ? 'חילוק' : 'כפל'} קודם לחיבור ולחיסור${s.pre ? ' — גם כשהוא לא כתוב ראשון' : ''}. לכן מתחילים מ־${M(s.inner)}.`
        : `אין כאן סוגריים, ושתי הפעולות באותה דרגה. לכן פותרים לפי הסדר, משמאל לימין: קודם ${M(s.inner)}.`;
    return [
      frame(board([l1]), 'בתרגיל הזה יש שתי פעולות. קודם מחליטים: מה מחשבים ראשון?'),
      frame(board([l1hot]), why),
      frame(board([l1hot, l2]), `${M(`${s.inner} = ${val}`)}. כותבים את התרגיל מחדש: במקום ${M(s.hot)} כותבים ${M(val)}.`),
      frame(board([l1hot, l2, l3]), `נשאר תרגיל אחד: ${M(`${rest} = ${ans}`)}. זו התשובה.`),
    ];
  }

  /* --- multiplication as rows, division as dealing, an unknown as jumps */
  function demoMul(a, b) {
    const swap = a > 6 && b < a, rows = swap ? b : a, cols = swap ? a : b, c = a * b;
    const chips = k => `<div class="chips" dir="ltr">${Array.from({ length: rows }, (_, i) => `<span class="chip2${i < k ? (i === k - 1 ? ' on new' : ' on') : ''}">${i < k ? (i + 1) * cols : ''}</span>`).join('')}</div>`;
    const out = [frame(dotsSvg(rows, cols, 0) + chips(0), `${M(`${a} × ${b}`)} פירושו ${a} קבוצות של ${b}.${swap ? ` נוח יותר לחשוב על ${b} קבוצות של ${a} — התוצאה אותה תוצאה.` : ''} נסדר ${rows} שורות, ובכל שורה ${cols} עיגולים.`)];
    for (let r = 1; r <= rows; r++) out.push(frame(dotsSvg(rows, cols, r) + chips(r), r === 1 ? `שורה ראשונה: ${M(cols)} עיגולים.` : `עוד שורה של ${cols}: ${M(`${(r - 1) * cols} + ${cols} = ${r * cols}`)}.`));
    out.push(frame(dotsSvg(rows, cols, rows) + chips(rows).replace('<div class="chips"', `<div data-res="${c}" class="chips"`), `${rows} שורות של ${cols} הן ${M(c)}. לכן ${M(`${a} × ${b} = ${c}`)}.`));
    return out;
  }
  function demoSkip(o) {
    const n = o.target / o.by, head = o.show ? `<div class="demo-expr" dir="ltr">${o.show}</div>` : '';
    const chips = k => `${head}<div class="chips hop" dir="ltr" data-res="${k}">${Array.from({ length: Math.min(n, k + 1) }, (_, i) => `<span class="chip2${i < k ? (i === k - 1 ? ' on new' : ' on') : ''}"><small>${i < k ? i + 1 : ''}</small>${i < k ? (i + 1) * o.by : '?'}</span>`).join('')}</div>`;
    const out = [frame(chips(0), o.ask)];
    for (let k = 1; k <= n; k++) out.push(frame(chips(k), k === 1 ? `קפיצה ראשונה: ${M(o.by)}.` : `קפיצה ${k}: ${M(`${(k - 1) * o.by} + ${o.by} = ${k * o.by}`)}.`));
    out.push(frame(chips(n), o.end));
    return out;
  }
  const skipMul = (by, target) => ({ t: 'skip', by, target, ask: `מחפשים: כמה פעמים ${M(by)} נותן ${M(target)}? קופצים בקפיצות של ${by} וסופרים את הקפיצות.`, end: `הגענו ל־${M(target)} אחרי ${target / by} קפיצות. לכן המספר החסר הוא ${M(target / by)}. בדיקה: ${M(`${target / by} × ${by} = ${target}`)}.` });
  const skipDiv = (n, b) => ({ t: 'skip', by: b, target: n, ask: `מחפשים: ${M(n)} לחלק לכמה שווה ${M(b)}? אפשר לשאול: כמה פעמים ${M(b)} נכנס ב־${M(n)}? קופצים בקפיצות של ${b}.`, end: `${M(b)} נכנס ב־${M(n)} בדיוק ${n / b} פעמים. לכן המספר החסר הוא ${M(n / b)}. בדיקה: ${M(`${n} ÷ ${n / b} = ${b}`)}.` });
  function demoDiv(n, a) {
    const b = n / a;
    if (a > 5 || b > 10) return demoSkip({ by: a, target: n, ask: `${M(`${n} ÷ ${a}`)}: שואלים כמה פעמים ${M(a)} נכנס ב־${M(n)}. קופצים בקפיצות של ${a} וסופרים את הקפיצות.`, end: `הגענו ל־${M(n)} אחרי ${b} קפיצות: ${M(a)} נכנס ב־${M(n)} בדיוק ${b} פעמים. לכן ${M(`${n} ÷ ${a} = ${b}`)}.` });
    const left = k => `<div class="leftover" data-res="${k}">נשארו לחלק: <b>${M(n - k * a)}</b></div>`;
    const out = [frame(groupsSvg(a, b, 0) + left(0), `${M(`${n} ÷ ${a}`)}: מחלקים ${n} כדורים שווה בשווה ל־${a} קופסאות. בכל סיבוב שמים כדור אחד בכל קופסה.`)];
    for (let r = 1; r <= b; r++) out.push(frame(groupsSvg(a, b, r) + left(r), `סיבוב ${r}: כדור אחד לכל קופסה. חילקנו כבר ${r * a} כדורים.`));
    out.push(frame(groupsSvg(a, b, b) + left(b), `כל הכדורים חולקו, ובכל קופסה יש ${b}. לכן ${M(`${n} ÷ ${a} = ${b}`)}. בדיקה בכפל: ${M(`${a} × ${b} = ${n}`)}.`));
    return out;
  }

  /* --- a word problem, read the way one should */
  function demoStory(o) {
    const facts = `<div class="chips facts">${o.facts.map(x => `<span class="chip2 on">${x}</span>`).join('')}</div>`;
    const calcs = k => `<div class="lines" dir="ltr">${o.calcs.slice(0, k).map(c => `<div class="ln">${c}</div>`).join('')}</div>`;
    const card = (askOn, more) => `<div class="story"><p>${o.text} <span class="ask${askOn ? ' on' : ''}">${o.ask}</span></p>${more || ''}</div>`;
    const out = [frame(card(false), 'קוראים את הסיפור לאט, עד הסוף.'), frame(card(true), `מה שואלים? ${o.ask}`), frame(card(true, facts), 'מה יודעים? מוציאים מהסיפור את המספרים החשובים.'), frame(card(true, facts), o.why)];
    o.calcs.forEach((c, i) => out.push(frame(card(true, facts + calcs(i + 1)), o.says[i])));
    out.push(frame(card(true, facts + calcs(o.calcs.length) + `<p class="final" data-res="${o.result}">${o.answer}</p>`), 'עונים במשפט מלא, ובודקים שהתשובה הגיונית.'));
    return out;
  }
  const STORY = {
    mul() {
      const n = ri(3, 8), per = ri(3, 9), kid = pick(['ליואב', 'לנועה', 'לתמר', 'לאיתי']), thing = pick([['קופסאות', 'קופסה', 'עפרונות'], ['שקיות', 'שקית', 'סוכריות'], ['מדפים', 'מדף', 'ספרים'], ['חבילות', 'חבילה', 'מדבקות']]);
      return { t: 'story', text: `${kid} יש ${n} ${thing[0]}. בכל ${thing[1]} יש ${per} ${thing[2]}.`, ask: `כמה ${thing[2]} יש ${kid} בסך הכול?`, facts: [`${n} ${thing[0]}`, `${per} ${thing[2]} בכל ${thing[1]}`],
        why: `יש ${n} קבוצות שוות של ${per}. כשמצרפים קבוצות שוות — כופלים.`, calcs: [`${n} × ${per} = ${n * per}`], says: [`${M(`${n} × ${per} = ${n * per}`)}.`], answer: `${kid} יש ${n * per} ${thing[2]} בסך הכול.`, result: n * per };
    },
    two() {
      const a = ri(120, 380), b = ri(25, 95), c = ri(15, 80), s1 = a + b, s2 = s1 + c, place = pick([['בספרייה', 'ספרים'], ['בחנות', 'כדורים'], ['במחסן', 'ארגזים']]);
      return { t: 'story', text: `${place[0]} היו ${a} ${place[1]}. ביום ראשון הביאו עוד ${b} ${place[1]}, וביום שני הביאו עוד ${c}.`, ask: `כמה ${place[1]} יש ${place[0]} עכשיו?`, facts: [`היו ${a}`, `עוד ${b}`, `עוד ${c}`],
        why: 'הוסיפו פעמיים, לכן מחברים — בשני שלבים, צעד אחרי צעד.', calcs: [`${a} + ${b} = ${s1}`, `${s1} + ${c} = ${s2}`], says: [`שלב ראשון, אחרי יום ראשון: ${M(`${a} + ${b} = ${s1}`)}.`, `שלב שני, אחרי יום שני: ${M(`${s1} + ${c} = ${s2}`)}.`], answer: `עכשיו יש ${place[0]} ${s2} ${place[1]}.`, result: s2 };
    },
    mulAdd() {
      const n = ri(3, 7), per = ri(4, 9), k = ri(12, 48), m = n * per, thing = pick([['חבילות של מדבקות', 'חבילה', 'מדבקות'], ['שקיות של גולות', 'שקית', 'גולות'], ['חבילות של קלפים', 'חבילה', 'קלפים']]);
      return { t: 'story', text: `לדנה היו ${k} ${thing[2]}. היא קנתה ${n} ${thing[0]}, ובכל ${thing[1]} יש ${per} ${thing[2]}.`, ask: `כמה ${thing[2]} יש לדנה עכשיו?`, facts: [`היו ${k}`, `${n} ${thing[0].split(' ')[0]}`, `${per} בכל ${thing[1]}`],
        why: 'יש כאן שני שלבים: קודם מחשבים כמה קנתה (קבוצות שוות — כפל), ואחר כך מוסיפים את מה שכבר היה לה (חיבור).', calcs: [`${n} × ${per} = ${m}`, `${m} + ${k} = ${m + k}`], says: [`כמה קנתה? ${M(`${n} × ${per} = ${m}`)}.`, `ויחד עם מה שהיה לה: ${M(`${m} + ${k} = ${m + k}`)}.`], answer: `עכשיו יש לדנה ${m + k} ${thing[2]}.`, result: m + k };
    },
  };

  /* --- reading a bar chart */
  const CHARTS = [
    { title: 'חיית המחמד האהובה על ילדי הכיתה', cats: ['כלב', 'חתול', 'דג', 'תוכי'], one: n => `כמה ילדים בחרו ב${n}?`, diff: (x, y) => `בכמה ילדים יותר בחרו ב${x} מאשר ב${y}?` },
    { title: 'הפרי האהוב על ילדי הכיתה', cats: ['תפוח', 'בננה', 'ענבים', 'אבטיח'], one: n => `כמה ילדים בחרו ב${n}?`, diff: (x, y) => `בכמה ילדים יותר בחרו ב${x} מאשר ב${y}?` },
    { title: 'איך הילדים מגיעים לבית הספר', cats: ['ברגל', 'באוטובוס', 'במכונית', 'באופניים'], one: n => `כמה ילדים מגיעים ${n}?`, diff: (x, y) => `בכמה ילדים יותר מגיעים ${x} מאשר ${y}?` },
  ];
  function chartSpec(mode) {
    const c = pick(CHARTS), step = pick([1, 2, 5]), values = shuffle([2, 3, 4, 5, 6, 7, 8]).slice(0, 4).map(v => v * step);
    let i = ri(0, 3), j = (i + ri(1, 3)) % 4; if (values[i] < values[j]) [i, j] = [j, i];
    return { t: 'data', mode, title: c.title, cats: c.cats, values, step, i, j, ask: mode === 'read' ? c.one(c.cats[i]) : c.diff(c.cats[i], c.cats[j]) };
  }
  function demoData(o) {
    const chart = (extra, more) => `<div class="board"><h4>${o.title}</h4>${barsSvg(o.cats, o.values, o.step, extra)}${more || ''}</div>`;
    const vi = o.values[o.i], vj = o.values[o.j];
    if (o.mode === 'read') return [
      frame(chart(), `זו דיאגרמת עמודות. מתחת לכל עמודה כתוב השם שלה, והגובה שלה מראה כמה ילדים. המספרים שבצד קופצים ב־${o.step}.`),
      frame(chart({ hl: [o.i] }), `שאלה: ${o.ask} מוצאים את העמודה שמתחתיה כתוב ״${o.cats[o.i]}״.`),
      frame(chart({ hl: [o.i], guides: [o.i] }), `מראש העמודה הולכים ישר הצידה, אל המספרים שבצד: ${M(vi)}.`),
      frame(chart({ hl: [o.i], guides: [o.i] }, `<p class="final" data-res="${vi}">${vi} ילדים</p>`), `התשובה: ${M(vi)} ילדים.`),
    ];
    const calc = `<div class="lines" dir="ltr"><div class="ln">${vi} − ${vj} = ${vi - vj}</div></div>`;
    return [
      frame(chart(), `שאלה: ${o.ask}`),
      frame(chart({ hl: [o.i, o.j] }), 'מוצאים את שתי העמודות שהשאלה מדברת עליהן.'),
      frame(chart({ hl: [o.i, o.j], guides: [o.i, o.j] }), `קוראים את הגובה של כל אחת: ${o.cats[o.i]} — ${M(vi)}, ${o.cats[o.j]} — ${M(vj)}.`),
      frame(chart({ hl: [o.i, o.j], guides: [o.i, o.j] }, calc), `כדי לדעת בכמה יותר — מחסרים: ${M(`${vi} − ${vj} = ${vi - vj}`)}.`),
      frame(chart({ hl: [o.i, o.j], guides: [o.i, o.j] }, calc + `<p class="final" data-res="${vi - vj}">${vi - vj} ילדים יותר</p>`), `התשובה: ${M(vi - vj)} ילדים יותר.`),
    ];
  }

  /* --- geometry */
  const angleKind = deg => deg === 180 ? 'straight' : deg === 90 ? 'right' : deg < 90 ? 'acute' : 'obtuse';
  function demoAngle(o) {
    const t = angleKind(o.deg), rot0 = o.rot != null ? o.rot : 0;
    const pic = extra => angleSvg(o.deg, Object.assign({ W: 250, H: 200, len1: 86, len2: 86, rot: rot0, room: 1, square: false }, extra));
    const end = {
      acute: 'הקרן השנייה עוברת על הדף, בתוך הפינה. כלומר הזווית קטנה מזווית ישרה: זו <b>זווית חדה</b>.',
      right: 'הקרן השנייה מונחת בדיוק על השפה השנייה של הדף. הזווית שווה לפינה של דף: זו <b>זווית ישרה</b>. מסמנים אותה בריבוע קטן.',
      obtuse: 'הקרן השנייה נשארת מחוץ לדף. כלומר הזווית גדולה מזווית ישרה: זו <b>זווית קהה</b>.',
      straight: 'הקרן השנייה ממשיכה את הראשונה בקו ישר אחד, הרחק מחוץ לדף. זו <b>זווית שטוחה</b> — כמו שתי זוויות ישרות יחד.',
    }[t];
    return [
      frame(pic(), 'לזווית יש קודקוד (הנקודה) ושתי קרניים שיוצאות ממנו. רוצים לדעת איזו זווית זו.'),
      frame(pic({ paper: 1 }), 'מניחים פינה של דף על הקודקוד, כך ששפה אחת של הדף מונחת בדיוק על קרן אחת.'),
      frame(pic({ paper: 1 }), 'עכשיו מסתכלים על הקרן השנייה: האם היא על הדף, בדיוק על השפה שלו, או מחוץ לדף?'),
      frame(pic({ paper: 1, square: t === 'right' }).replace('<svg ', `<svg data-res="${ANG[t]}" `), end),
    ];
  }
  /** The live angle of the summary sheet: a slider opens it, a paper corner can be laid on it. */
  function angleLab(deg, paper) {
    const t = angleKind(deg);
    return { html: angleSvg(deg, { W: 260, H: 170, len1: 100, len2: 100, rot: -deg, fixed: [130, 152], paper: paper ? 2 : 0, square: true }), name: ANG[t], type: t };
  }
  function demoTriAngles(o) {
    const base = triFromAngles(...o.ang), kinds = [0, 1, 2].map(i => classify(cornerAngle(base[(i + 2) % 3], base[i], base[(i + 1) % 3])));
    const k = kinds.includes('right') ? 'right' : kinds.includes('obtuse') ? 'obtuse' : 'acute', rot0 = o.rot != null ? o.rot : 0;
    const pic = extra => triSvg(base, Object.assign({ W: 250, H: 200, rot: rot0, flip: !!o.flip }, extra)), ORD = ['הראשונה', 'השנייה', 'השלישית'];
    const word = { acute: 'חדה — קטנה מפינה של דף', right: 'ישרה — בדיוק כמו פינה של דף (מסומנת בריבוע קטן)', obtuse: 'קהה — פתוחה יותר מפינה של דף' };
    const out = [frame(pic(), 'כדי לתת למשולש שם לפי הזוויות, בודקים את שלוש הזוויות שלו, אחת־אחת.')];
    kinds.forEach((kd, i) => out.push(frame(pic({ wedge: i }), `הזווית ${ORD[i]} (הצבועה): ${word[kd]}.`)));
    out.push(frame(pic().replace('<svg ', `<svg data-res="${TA[k]}" `), `במשולש הזה ${TA_WHY[k]}. לכן זהו משולש <b>${TA[k]}</b>.`));
    return out;
  }
  function demoTriSides(o) {
    const s = o.sides, k = sideKind(s), base = triPoints(s[1], s[2], s[0]), rot0 = o.rot != null ? o.rot : 0;
    const pic = colors => triSvg(base, { W: 250, H: 200, rot: rot0, flip: !!o.flip, labels: s, right: false, sideColors: colors });
    const out = [frame(pic(), 'כדי לתת למשולש שם לפי הצלעות, משווים בין האורכים של שלוש הצלעות.')];
    let last;
    if (k === 'equi') { last = [C.mint, C.mint, C.mint]; out.push(frame(pic(last), `שלוש הצלעות שוות: כל אחת ${s[0]} ס״מ.`)); }
    else if (k === 'iso') {
      const odd = s.findIndex(v => s.filter(x => x === v).length === 1), eq = [0, 1, 2].filter(i => i !== odd), two = [0, 1, 2].map(i => i === odd ? null : C.mint);
      out.push(frame(pic(two), `שתי הצלעות הצבועות שוות: כל אחת ${s[eq[0]]} ס״מ. קוראים להן שוקיים.`));
      last = [0, 1, 2].map(i => i === odd ? C.coral : C.mint); out.push(frame(pic(last), `הצלע השלישית שונה מהן: ${s[odd]} ס״מ.`));
    } else { last = [C.mint, C.coral, C.sky]; out.push(frame(pic(last), `לכל צלע אורך אחר: ${s[0]}, ${s[1]} ו־${s[2]} ס״מ. אין כאן שתי צלעות שוות.`)); }
    out.push(frame(pic(last).replace('<svg ', `<svg data-res="${TS[k]}" `), `${TS_WHY[k]}. לכן זהו משולש <b>${TS[k]}</b>.`));
    return out;
  }
  function demoPoly(o) {
    const n = o.pts.length, pic = extra => polySvg(o.pts, Object.assign({ W: 250, H: 200 }, extra));
    const out = [frame(pic({ upTo: 0 }), 'סופרים את הקודקודים (הפינות). כדי לא להתבלבל, בוחרים קודקוד ראשון וממשיכים לפי הסדר סביב הצורה.')];
    for (let k = 1; k <= n; k++) out.push(frame(pic({ upTo: k }), k === 1 ? 'קודקוד ראשון.' : k === n ? `קודקוד ${k} — והקפנו את כל הצורה.` : `קודקוד ${k}.`));
    out.push(frame(pic({ numbers: true }).replace('<svg ', `<svg data-res="${n}" `), `יש ${n} קודקודים. ${POLY_RULE}${POLY[n] ? ` למצולע כזה קוראים <b>${POLY[n]}</b>.` : ''}`));
    return out;
  }

  /** The frames of a demonstration, or null when the spec cannot be shown. */
  function demo(spec) {
    if (!spec) return null;
    switch (spec.t) {
      case 'add': return demoAdd(spec.a, spec.b, spec.intro);
      case 'sub': return demoSub(spec.a, spec.b, spec.intro);
      case 'order': return demoOrder(spec.expr);
      case 'mul': return demoMul(spec.a, spec.b);
      case 'div': return demoDiv(spec.n, spec.a);
      case 'skip': return demoSkip(spec);
      case 'story': return demoStory(spec);
      case 'data': return demoData(spec);
      case 'angle': return demoAngle(spec);
      case 'triA': return demoTriAngles(spec);
      case 'triS': return demoTriSides(spec);
      case 'poly': return demoPoly(spec);
      default: return null;
    }
  }

  /** The demonstration that explains this very question, where one fits. */
  function deriveDemo(item) {
    const m = item.meta || {};
    if (m.calc && m.calc[1] === '+') return { t: 'add', a: m.calc[0], b: m.calc[2] };
    if (m.calc) return { t: 'sub', a: m.calc[0], b: m.calc[2] };
    if (item.topic === 'angles' && item.gen === 'type' && m.deg != null) return { t: 'angle', deg: m.deg, rot: m.rot };
    if (item.topic === 'tri' && item.gen === 'byAngles' && m.angles) return { t: 'triA', ang: m.angles, rot: m.rot, flip: m.flip };
    if (item.topic === 'tri' && (item.gen === 'bySidesLabels' || item.gen === 'bySidesText') && m.sides) return { t: 'triS', sides: m.sides, rot: m.rot, flip: m.flip };
    if (item.topic === 'poly' && (item.gen === 'count' || item.gen === 'namePic') && m.pts) return { t: 'poly', pts: m.pts };
    if (!item.expr || item.kind !== 'num') return null;
    const e = item.expr.split(BOX).join('□').replace(/ = \?$/, ''); let x;
    const table = v => v >= 2 && v <= 10;
    if ((x = e.match(/^(\d+) × (\d+)$/))) return table(+x[1]) && table(+x[2]) ? { t: 'mul', a: +x[1], b: +x[2] } : null;
    if ((x = e.match(/^(\d+) ÷ (\d+)$/))) return table(+x[2]) && +x[1] % +x[2] === 0 && table(+x[1] / +x[2]) ? { t: 'div', n: +x[1], a: +x[2] } : null;
    if ((x = e.match(/^□ × (\d+) = (\d+)$/)) || (x = e.match(/^(\d+) × □ = (\d+)$/))) return table(+x[1]) && table(+x[2] / +x[1]) ? skipMul(+x[1], +x[2]) : null;
    if ((x = e.match(/^(\d+) ÷ □ = (\d+)$/))) return table(+x[2]) && table(+x[1] / +x[2]) ? skipDiv(+x[1], +x[2]) : null;
    if ((x = e.match(/^□ \+ (\d+) = (\d+)$/)) || (x = e.match(/^(\d+) \+ □ = (\d+)$/))) return { t: 'sub', a: +x[2], b: +x[1], intro: `הפעולה ההפוכה לחיבור היא חיסור. כדי למצוא את המספר החסר מחשבים ${M(`${x[2]} − ${x[1]}`)}.` };
    if ((x = e.match(/^□ − (\d+) = (\d+)$/))) return { t: 'add', a: +x[2], b: +x[1], intro: `הפעולה ההפוכה לחיסור היא חיבור. כדי למצוא את המספר החסר מחשבים ${M(`${x[2]} + ${x[1]}`)}.` };
    if ((x = e.match(/^(\d+) − □ = (\d+)$/))) return { t: 'sub', a: +x[1], b: +x[2], intro: `כדי למצוא כמה חיסרו, מחסרים את התוצאה מהמספר הראשון: ${M(`${x[1]} − ${x[2]}`)}.` };
    if (orderSpec(e) && demoOrder(e)) return { t: 'order', expr: e };
    return null;
  }

  /** The demonstrations of a topic's summary sheet: a title for the tab, and a maker of a fresh example. */
  function sheetDemos(topic) {
    switch (topic) {
      case 'ops': return [
        { title: 'כפל לפני חיבור', make: () => { const a = ri(3, 30), b = ri(2, 9), c = ri(2, 9); return { t: 'order', expr: chance(.5) ? `${a} + ${b} × ${c}` : `${b * c + a} − ${b} × ${c}` }; } },
        { title: 'סוגריים', make: () => { const p = ri(2, 7), r = ri(1, 10 - p), c = ri(2, 9), d = ri(2, 9), y = ri(1, 9); return { t: 'order', expr: chance(.5) ? `(${p} + ${r}) × ${c}` : `${c} × (${d + y} − ${y})` }; } },
        { title: 'משמאל לימין', make: () => { const x = ri(40, 90), m = ri(5, 25), p = ri(3, 14); return { t: 'order', expr: `${x} − ${m} + ${p}` }; } }];
      case 'addsub': return [
        { title: 'חיבור עם המרה', make: () => { const [a, b] = addPair(true); return { t: 'add', a, b }; } },
        { title: 'חיסור עם המרה', make: () => { const [a, b] = subPair(true, false); return { t: 'sub', a, b }; } },
        { title: 'חיסור כשיש 0', make: () => { const [a, b] = subPair(true, true); return { t: 'sub', a, b }; } }];
      case 'mul': return [
        { title: 'מה זה כפל?', make: () => ({ t: 'mul', a: ri(2, 5), b: ri(3, 8) }) },
        { title: 'כפל עם נעלם', make: () => { const a = ri(3, 8), b = ri(3, 9); return Object.assign(skipMul(b, a * b), { show: `${BOX} × ${b} = ${a * b}` }); } }];
      case 'div': return [
        { title: 'מחלקים שווה בשווה', make: () => { const a = ri(2, 5), b = ri(2, 6); return { t: 'div', n: a * b, a }; } },
        { title: 'חילוק עם נעלם', make: () => { const a = ri(3, 9), b = ri(3, 9); return Object.assign(skipDiv(a * b, b), { show: `${a * b} ÷ ${BOX} = ${b}` }); } }];
      case 'word': return [{ title: 'בעיה בכפל', make: STORY.mul }, { title: 'שני שלבים', make: STORY.two }, { title: 'כפל ואז חיבור', make: STORY.mulAdd }];
      case 'data': return [{ title: 'קוראים עמודה', make: () => chartSpec('read') }, { title: 'משווים שתי עמודות', make: () => chartSpec('diff') }];
      case 'angles': return [{ title: 'בודקים עם פינה של דף', make: () => ({ t: 'angle', deg: angDeg(pick(['acute', 'right', 'obtuse'])), rot: ri(0, 359) }) }];
      case 'tri': return [
        { title: 'לפי הזוויות', make: () => ({ t: 'triA', ang: shuffle(pick(ROOMY)), rot: pick([0, 180]), flip: chance(.5) }) },
        { title: 'לפי הצלעות', make: () => ({ t: 'triS', sides: shuffle(pick(TRI_SIDES[pick(['equi', 'iso', 'scal'])])), rot: 0, flip: false }) }];
      case 'poly': return [{ title: 'סופרים קודקודים', make: () => ({ t: 'poly', pts: randomPolygon(pick([4, 5, 6, 8])) }) }];
      default: return [];
    }
  }

  /* ------------------------------------------------------------------ topics and the summary sheets */
  const icon = body => `<svg viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`, txt = (s, size) => `<text x="24" y="${size > 24 ? 33 : 31}" text-anchor="middle" font-size="${size}" font-weight="700" fill="#fff">${s}</text>`;
  const TOPICS = [
    { id: 'ops', group: 'math', title: 'פעולות במספרים', sub: 'סדר פעולות, שמות ותכונות', color: C.violet, icon: icon(txt('( )', 22)) },
    { id: 'addsub', group: 'math', title: 'חיבור וחיסור עד 1,000', sub: 'עם המרה ובלי המרה', color: C.mint, icon: icon(txt('+ −', 24)) },
    { id: 'mul', group: 'math', title: 'לוח הכפל', sub: 'כפל וכפל עם נעלם', color: C.coral, icon: icon(txt('×', 34)) },
    { id: 'div', group: 'math', title: 'חילוק', sub: 'חילוק וחילוק עם נעלם', color: C.sky, icon: icon(txt('÷', 34)) },
    { id: 'word', group: 'math', title: 'בעיות מילוליות', sub: 'כפל, חיבור ושני שלבים', color: C.pink, icon: icon('<path d="M9 12h30a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H22l-9 7v-7H9a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3z" fill="#fff"/>') },
    { id: 'data', group: 'math', title: 'דיאגרמות ונתונים', sub: 'קוראים ומנתחים', color: '#e89b00', icon: icon('<rect x="8" y="24" width="8" height="16" rx="2" fill="#fff"/><rect x="20" y="10" width="8" height="30" rx="2" fill="#fff"/><rect x="32" y="18" width="8" height="22" rx="2" fill="#fff"/>') },
    { id: 'angles', group: 'geo', title: 'זוויות', sub: 'חדה, ישרה, קהה', color: C.violet, icon: icon('<path d="M10 38h30M10 38L32 10" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none"/>') },
    { id: 'tri', group: 'geo', title: 'משולשים', sub: 'לפי זוויות ולפי צלעות', color: C.mint, icon: icon('<path d="M24 8l17 30H7z" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>') },
    { id: 'poly', group: 'geo', title: 'מצולעים וקודקודים', sub: 'צלעות, קודקודים ותכונות', color: C.coral, icon: icon('<path d="M24 6l16 9v18l-16 9-16-9V15z" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>') },
  ];
  const mini = (pic, cap) => `<figure class="mini">${pic}<figcaption>${cap}</figcaption></figure>`;
  const small = { W: 130, H: 100, len1: 44, len2: 44 };
  const SHEETS = {
    ops: () => ({ points: ['<b>סדר פעולות:</b> קודם סוגריים, אחר כך כפל וחילוק, ובסוף חיבור וחיסור.', 'כשיש רק חיבור וחיסור — פותרים משמאל לימין.', '<b>שמות התוצאות:</b> חיבור ← סכום · חיסור ← הפרש · כפל ← מכפלה · חילוק ← מנה.', `כפל ב־0 שווה 0. כפל ב־1 וחילוק ב־1 לא משנים את המספר.`, `בחיבור ובכפל מותר להחליף את הסדר: ${M('7 × 8 = 8 × 7')}. בחיסור ובחילוק — אסור.`] }),
    addsub: () => ({ points: ['כותבים אחדות מתחת לאחדות, עשרות מתחת לעשרות ומאות מתחת למאות.', 'מתחילים תמיד מטור האחדות.', '<b>בחיבור:</b> אם בטור יצא 10 או יותר — ממירים 10 אחדות לעשרת אחת (או 10 עשרות למאה אחת).', '<b>בחיסור:</b> אם אין מספיק כדי לחסר — ממירים עשרת אחת ל־10 אחדות (או מאה אחת ל־10 עשרות).', 'בודקים את התשובה בפעולה ההפוכה: חיבור בודקים בחיסור, וחיסור בודקים בחיבור.'], pics: vertHtml(268, 157, '+', { result: 425, carries: [0, 1, 1, 0] }) }),
    mul: () => ({ points: [`כפל הוא חיבור חוזר: ${M('4 + 4 + 4 = 3 × 4')}.`, `מותר להחליף את סדר הגורמים: ${M('6 × 8 = 8 × 6')}.`, `<b>כפל עם נעלם:</b> ${M(`7 × ${BOX} = 56`)} — שואלים ״7 כפול כמה שווה 56?״ או מחלקים: ${M('56 ÷ 7 = 8')}.`, `<b>דרכים נוחות:</b> כפל ב־9 הוא כפל ב־10 פחות המספר · כפל ב־4 הוא להכפיל פעמיים · כפל ב־5 הוא חצי מכפל ב־10.`], pics: dotsSvg(3, 4) }),
    div: () => ({ points: [`חילוק הוא הפעולה ההפוכה לכפל: ${M('42 ÷ 6 = 7')} כי ${M('6 × 7 = 42')}.`, `<b>חילוק עם נעלם:</b> ${M(`42 ÷ ${BOX} = 7`)} ← מחלקים: ${M('42 ÷ 7 = 6')}.`, `${M(`${BOX} ÷ 6 = 7`)} ← כופלים: ${M('7 × 6 = 42')}.`, 'מספר שמחלקים ב־1 לא משתנה. מספר שמחלקים בעצמו שווה 1.', 'תמיד אפשר לבדוק חילוק בעזרת כפל.'], pics: groupsSvg(3, 4) }),
    word: () => ({ points: ['קוראים את הסיפור עד הסוף ושואלים: מה יודעים? מה צריך למצוא?', '<b>קבוצות שוות</b> (״בכל... יש״, ״פי״) ← כפל.', '<b>מצרפים</b> (״עוד״, ״יחד״, ״בסך הכול״) ← חיבור.', '״נשארו״, ״בכמה יותר״ ← חיסור. ״שווה בשווה״ ← חילוק.', 'בבעיה של שני שלבים פותרים שלב אחרי שלב, וכותבים תשובה מלאה.'] }),
    data: () => ({ points: ['קוראים קודם את הכותרת, ומה כתוב מתחת לכל עמודה.', 'בודקים בכמה קופץ הציר: ב־1, ב־2, ב־5 או ב־10.', 'גובה העמודה מראה את הכמות. עמודה שנגמרת בין שני קווים — היא באמצע ביניהם.', '<b>בפיקטוגרמה</b> בודקים במקרא כמה שווה כל סמל, וכופלים במספר הסמלים.', '״בסך הכול״ ← מחברים. ״בכמה יותר״ ← מחסרים.'], pics: barsSvg(['תפוח', 'בננה', 'תות'], [6, 10, 4], 2) }),
    angles: () => ({ points: ['לזווית יש <b>קודקוד אחד</b> ו<b>שתי שוקיים</b>.', '<b>זווית ישרה</b> — כמו פינה של דף. מסמנים אותה בריבוע קטן.', '<b>זווית חדה</b> קטנה מישרה. <b>זווית קהה</b> גדולה מישרה. <b>זווית שטוחה</b> נראית כמו קו ישר.', 'גודל הזווית נקבע לפי מידת הפתיחה — לא לפי אורך השוקיים.'], pics: `<div class="minis">${mini(angleSvg(45, { ...small, rot: 300 }), 'חדה')}${mini(angleSvg(90, { ...small, rot: 270 }), 'ישרה')}${mini(angleSvg(130, { ...small, rot: 230 }), 'קהה')}${mini(angleSvg(180, { ...small, rot: 0 }), 'שטוחה')}</div>` }),
    tri: () => {
      const t = (ang, o, cap) => mini(triSvg(triFromAngles(...ang), Object.assign({ W: 130, H: 100, rot: 0, flip: false, pad: 14 }, o)), cap);
      return { points: ['<b>לפי הזוויות:</b> חד־זוויות (3 זוויות חדות) · ישר־זווית (זווית ישרה אחת) · קהה־זווית (זווית קהה אחת).', '<b>לפי הצלעות:</b> שווה־צלעות (3 צלעות שוות) · שווה־שוקיים (2 צלעות שוות) · שונה־צלעות (כל הצלעות שונות).', 'לכל משולש יש שני שמות: אחד לפי הצלעות ואחד לפי הזוויות.', 'צלעות שוות מסמנים באותו מספר של קווים קטנים.'],
        pics: `<div class="minis">${t([70, 60, 50], {}, 'חד־זוויות')}${t([90, 55, 35], {}, 'ישר־זווית')}${t([25, 40, 115], {}, 'קהה־זווית')}${t([60, 60, 60], { ticks: [1, 1, 1] }, 'שווה־צלעות')}${t([70, 70, 40], { ticks: ticksFor([70, 70, 40]) }, 'שווה־שוקיים')}${t([75, 62, 43], { ticks: [1, 2, 3] }, 'שונה־צלעות')}</div>` };
    },
    poly: () => ({ points: ['<b>מצולע</b> הוא צורה סגורה שכל הצלעות שלה קווים ישרים.', '<b>קודקוד</b> הוא הנקודה שבה נפגשות שתי צלעות.', POLY_RULE, '3 צלעות — משולש · 4 — מרובע · 5 — מחומש · 6 — משושה · 8 — מתומן.', '<b>ריבוע:</b> 4 צלעות שוות ו־4 זוויות ישרות. <b>מלבן:</b> 4 זוויות ישרות.'],
      pics: `<div class="minis">${NAMED.map(n => mini(polySvg(regularPolygon(n), { W: 110, H: 90, pad: 12 }), POLY[n])).join('')}</div>` }),
  };

  /* ------------------------------------------------------------------ building a round */
  const MIX = { ops: 2, addsub: 3, mul: 3, div: 2, word: 3, data: 2, angles: 2, tri: 2, poly: 1 }; // 20 questions, like the exam's list
  const signature = x => [x.prompt, x.expr || '', x.answer, x.kind === 'num' && x.visual ? x.visual.length : ''].join('|');

  function make(topic, seen, counts, per) {
    let last = null; const total = T[topic].reduce((n, g) => n + g[0], 0);
    for (let t = 0; t < 80; t++) {
      const e = weighted(T[topic].map(g => [g[0], g]));
      // no kind of question takes over a round: its share follows its weight
      if (counts && (counts[e[1]] || 0) >= Math.max(1, Math.ceil(per * e[0] / total * 1.4)) && t < 60) continue;
      const item = e[2]();
      if (!item) continue;
      item.topic = topic; item.gen = e[1]; item.demo = item.demo || deriveDemo(item); last = item;
      const sig = signature(item);
      if (seen && seen.has(sig)) continue;
      if (seen) seen.add(sig);
      if (counts) counts[e[1]] = (counts[e[1]] || 0) + 1;
      return item;
    }
    return last;
  }
  /** topics: 'all' for the mixed test in the exam's order, or a list of topic ids shared evenly. */
  function makeSet(topics, count) {
    const seen = new Set(), out = [], plan = [];
    if (topics === 'all') { const k = count / 20; for (const t of TOPICS) { const n = Math.max(1, Math.round(MIX[t.id] * k)); for (let i = 0; i < n; i++) plan.push(t.id); } }
    else { const ids = TOPICS.map(t => t.id).filter(id => topics.includes(id)); for (let i = 0; i < count; i++) plan.push(ids[i % ids.length]); plan.sort((a, b) => ids.indexOf(a) - ids.indexOf(b)); }
    const counts = {};
    for (const id of plan) { counts[id] = counts[id] || {}; const per = plan.filter(x => x === id).length; out.push(make(id, seen, counts[id], per)); }
    return out.filter(Boolean);
  }
  const clean = s => String(s).replace(/[\s,\u200e\u200f]/g, '').replace(/^0+(?=\d)/, '');
  const isCorrect = (item, given) => given != null && given !== '' && (item.kind === 'num' ? clean(given) === clean(item.answer) : String(given) === item.answer);

  /** One question of one named kind (used by the gallery and by the checks). */
  function makeBy(topic, name) {
    const g = T[topic].find(x => x[1] === name);
    for (let t = 0; g && t < 80; t++) { const item = g[2](); if (item) { item.topic = topic; item.gen = name; item.demo = item.demo || deriveDemo(item); return item; } }
    return null;
  }
  const api = { TOPICS, SHEETS, MIX, makeSet, make: topic => make(topic), makeBy, isCorrect, setSeed, format: f, generators: T, demo, sheetDemos, angleLab,
    geometry: { cornerAngle, triFromAngles, triPoints, polygonOk, sideKind, shapeAngles, classify } };
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
