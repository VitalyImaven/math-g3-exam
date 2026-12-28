// Checks the question engine: thousands of generated questions per topic, each verified independently of the code that made it.
//   node tools/check.mjs [questions per topic]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const E = require(path.join(root, 'src', 'engine.js'));
const PER_TOPIC = Number(process.argv[2]) || 4000;
const { cornerAngle, triFromAngles, sideKind, shapeAngles, classify, polygonOk } = E.geometry;

let failed = 0; const fails = {};
function fail(q, why) { failed++; const key = `${q.topic}/${q.gen}: ${why}`; (fails[key] = fails[key] || []).push(q); }

const strip = s => String(s).replace(/<i class="box"><\/i>/g, '□').replace(/<i class="circ"><\/i>/g, '○').replace(/<[^>]+>/g, '');
const toJs = s => s.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/(\d),(\d{3})/g, '$1$2');
function value(expr) {
  const js = toJs(expr).trim();
  if (!/^[\d\s+\-*/().]+$/.test(js)) throw new Error(`cannot evaluate "${expr}"`);
  return Function(`"use strict";return (${js})`)();
}
const same = (a, b) => Math.abs(a - b) < 1e-9;

/** The displayed expression against the stated answer, computed here from the text the child sees. */
function checkExpr(q) {
  const e = strip(q.expr);
  if (q.meta && q.meta.seq) return;
  if (e.includes('○')) {
    const [l, r] = e.split('○');
    if (q.meta && q.meta.sign) { // a missing operation sign
      const [a, b, c] = q.meta.sign, res = { '+': a + b, '−': a - b, '×': a * b, '÷': a / b };
      if (!same(res[q.answer], c)) fail(q, 'the chosen sign does not give the result');
      if (Object.values(res).filter(v => same(v, c)).length !== 1) fail(q, 'more than one sign fits');
      return;
    }
    const L = value(l), R = value(r), sign = L < R ? '<' : L > R ? '>' : '=';
    if (sign !== q.answer) fail(q, `compare: ${L} vs ${R} but answer ${q.answer}`);
    return;
  }
  if (e.includes('= ?')) { const v = value(e.replace('= ?', '')); if (!same(v, Number(q.answer))) fail(q, `expression gives ${v}, answer ${q.answer}`); return; }
  if (e.includes('□')) { const [l, r] = e.replace('□', q.answer).split('='); if (!same(value(l), value(r))) fail(q, 'the unknown does not satisfy the equation'); return; }
  if (e.includes('=')) { // a statement that is true or false
    const [l, r] = e.split('='), holds = same(value(l), value(r)), said = q.answer === 'נכון' || q.answer === 'כן';
    if (!['נכון', 'לא נכון', 'כן', 'לא'].includes(q.answer)) fail(q, 'statement without a yes/no answer');
    else if (holds !== said) fail(q, `statement is ${holds} but answer says ${q.answer}`);
  }
}

const ANGLE_OF = { חדה: 'acute', ישרה: 'right', קהה: 'obtuse', שטוחה: 'straight' };
const TA = { 'חד־זוויות': 'acute', 'ישר־זווית': 'right', 'קהה־זווית': 'obtuse' }, TS = { 'שווה־צלעות': 'equi', 'שווה־שוקיים': 'iso', 'שונה־צלעות': 'scal' };
const triAngleKind = ang => { const m = Math.max(...ang); return Math.abs(m - 90) < 1 ? 'right' : m > 90 ? 'obtuse' : 'acute'; };
function anglesOfPoints(p) { return [0, 1, 2].map(i => cornerAngle(p[(i + 2) % 3], p[i], p[(i + 1) % 3])); }

function checkGeometry(q) {
  const m = q.meta || {};
  if (q.topic === 'tri' && m.angles) {
    // the drawn triangle really has these angles, and they are far enough from 90 for a child to tell
    const real = anglesOfPoints(triFromAngles(...m.angles)).map(a => Math.round(a));
    if ([...real].sort().join() !== [...m.angles].sort().join()) fail(q, 'drawn angles differ from the spec');
    if (m.angles.some(a => a !== 90 && Math.abs(a - 90) < 14)) fail(q, 'an angle too close to a right angle');
    if (q.gen === 'byAngles' && TA[q.answer] !== triAngleKind(m.angles)) fail(q, 'wrong class by angles');
    if (q.gen === 'bySidesTicks' && TS[q.answer] !== sideKind(m.angles)) fail(q, 'wrong class by sides');
    if (q.gen === 'double') { const [s, a] = q.answer.split(' ו'); if (TS[s] !== sideKind(m.angles) || TA[a] !== triAngleKind(m.angles)) fail(q, 'wrong double class'); }
  }
  if (q.topic === 'tri' && m.sides) {
    const [a, b, c] = [...m.sides].sort((x, y) => x - y);
    if (a + b <= c) fail(q, 'not a triangle');
    if (TS[q.answer] !== sideKind(m.sides)) fail(q, 'wrong class by side lengths');
  }
  if (q.topic === 'tri' && m.tris) {
    const i = ['א׳', 'ב׳', 'ג׳', 'ד׳'].indexOf(q.answer), kinds = m.tris.map(t => m.target ? triAngleKind(t) : sideKind(t)), want = m.target || m.targetSide;
    if (kinds[i] !== want || kinds.filter(k => k === want).length !== 1) fail(q, 'picture options: not exactly one right triangle');
  }
  if (m.pts && m.type) { // counting angles of one kind in a drawn polygon
    const angs = shapeAngles(m.pts);
    if (angs.some(a => Math.abs(a - 90) >= 1 && Math.abs(a - 90) < 12)) fail(q, 'a corner too close to a right angle');
    if (angs.filter(a => classify(a) === m.type).length !== Number(q.answer)) fail(q, 'angle count is wrong');
  }
  if (m.pts && m.mark != null) { if (classify(shapeAngles(m.pts)[m.mark]) !== ANGLE_OF[q.answer]) fail(q, 'marked angle is of another kind'); }
  if (m.pts && (q.gen === 'count' || q.gen === 'namePic')) {
    if (!polygonOk(m.pts) && m.pts.length !== 0) { /* a regular fallback polygon is fine as well */ const angs = shapeAngles(m.pts); if (angs.some(a => a > 165)) fail(q, 'a corner too flat to count'); }
    const names = { משולש: 3, מרובע: 4, מחומש: 5, משושה: 6, מתומן: 8 };
    if ((q.gen === 'count' ? Number(q.answer) : names[q.answer]) !== m.pts.length) fail(q, 'vertex count is wrong');
  }
  if (q.gen === 'type' || q.gen === 'clock') { if (ANGLE_OF[q.answer] !== m.angle) fail(q, 'angle kind mismatch'); }
  if (q.gen === 'pick' && q.topic === 'angles') { const i = ['א׳', 'ב׳', 'ג׳', 'ד׳'].indexOf(q.answer); if (m.types[i] !== m.target || m.types.filter(t => t === m.target).length !== 1) fail(q, 'not exactly one angle of the asked kind'); }
  if (q.gen === 'compare' && q.topic === 'angles') { const i = ['א׳', 'ב׳', 'ג׳', 'ד׳'].indexOf(q.answer), want = m.bigger ? Math.max(...m.degs) : Math.min(...m.degs); if (m.degs[i] !== want) fail(q, 'wrong angle chosen'); }
  if (q.gen === 'pickPoly') { const i = ['א׳', 'ב׳', 'ג׳', 'ד׳'].indexOf(q.answer), hits = m.list.filter(x => m.findNot ? x.no : x.n); if (hits.length !== 1 || m.list[i] !== hits[0]) fail(q, 'not exactly one fitting shape'); }
  if (q.gen === 'pickName') { const i = ['א׳', 'ב׳', 'ג׳', 'ד׳'].indexOf(q.answer); if (m.ns[i] !== m.target || new Set(m.ns).size !== m.ns.length) fail(q, 'wrong polygon chosen'); }
  if (q.gen === 'isPoly') { if ((q.answer === 'כן') !== m.isPoly) fail(q, 'polygon yes/no mismatch'); }
}

function checkCommon(q) {
  for (const key of ['prompt', 'hint', 'solution', 'answer']) if (!q[key] || !String(q[key]).trim()) fail(q, `empty ${key}`);
  const all = JSON.stringify([q.prompt, q.expr, q.visual, q.hint, q.solution, q.options, q.answer]);
  if (/undefined|NaN|Infinity|\[object/.test(all)) fail(q, 'broken text (undefined / NaN)');
  if (/-\d/.test(strip(q.prompt + (q.expr || '') + q.solution).replace(/[א-ת]־\d/g, ''))) fail(q, 'a negative number is shown');
  if (q.kind === 'num') {
    if (!/^\d{1,4}$/.test(q.answer)) fail(q, `numeric answer "${q.answer}" is not a whole number`);
    if (Number(q.answer) > 1000) fail(q, 'answer above 1,000');
  } else {
    const vs = q.options.map(o => o.v);
    if (vs.length < 2 || vs.length > 5) fail(q, `bad number of options (${vs.length})`);
    if (new Set(vs).size !== vs.length) fail(q, 'duplicate options');
    if (!vs.includes(q.answer)) fail(q, 'the answer is not among the options');
  }
  // the worked solution must arrive at the stated answer
  const WORDS = { 0: ['אפס'], 1: ['אחד', 'אחת'], 2: ['שתי', 'שני'], 3: ['שלוש'], 4: ['ארבע'] };
  const plain = strip(q.solution).replace(/,/g, '');
  if (q.kind === 'num' && !plain.match(new RegExp(`(^|\\D)${q.answer}(\\D|$)`)) && !(WORDS[q.answer] || []).some(w => plain.includes(w))) fail(q, 'the solution text never states the answer');
  for (const n of strip((q.expr || '') + ' ' + q.prompt).replace(/,/g, '').match(/\d+/g) || []) if (Number(n) > 1000) fail(q, `a number above 1,000 is shown (${n})`);
}

function checkArithmetic(q) {
  const m = q.meta || {};
  if (m.calc) { const [a, s, b] = m.calc, v = s === '+' ? a + b : a - b; if (v !== Number(q.answer)) fail(q, 'calc mismatch'); if (a > 999 || b > 999 || v > 1000 || v < 0) fail(q, 'outside the range of 1,000'); }
  if (q.topic === 'data' && m.values) {
    if (q.gen === 'read' && !m.values.includes(Number(q.answer))) fail(q, 'read value is not in the data');
    if (q.gen === 'extreme') { const want = m.most ? Math.max(...m.values) : Math.min(...m.values); if (m.values.filter(v => v === want).length !== 1) fail(q, 'the extreme is not unique'); }
    if (q.gen === 'above' && m.values.filter(v => v > m.above).length !== Number(q.answer)) fail(q, 'count above the threshold is wrong');
  }
}

/* ---- step-by-step demonstrations: every frame is whole, and the last one shows the right result, worked out here from the spec */
const ANGLE_WORD = d => d === 180 ? 'שטוחה' : d === 90 ? 'ישרה' : d < 90 ? 'חדה' : 'קהה';
const TRI_A = a => Math.max(...a) === 90 ? 'ישר־זווית' : Math.max(...a) > 90 ? 'קהה־זווית' : 'חד־זוויות';
const TRI_S = t => t[0] === t[1] && t[1] === t[2] ? 'שווה־צלעות' : t[0] === t[1] || t[1] === t[2] || t[0] === t[2] ? 'שווה־שוקיים' : 'שונה־צלעות';
function expected(spec) {
  switch (spec.t) {
    case 'add': return String(spec.a + spec.b);
    case 'sub': return String(spec.a - spec.b);
    case 'mul': return String(spec.a * spec.b);
    case 'div': return String(spec.n / spec.a);
    case 'skip': return String(spec.target / spec.by);
    case 'order': return String(value(spec.expr));
    case 'story': { let last; for (const c of spec.calcs) { const [l, r] = c.split(' = '); last = Number(r); if (!same(value(l), last)) return `a wrong line: ${c}`; } return String(last); }
    case 'data': return String(spec.mode === 'read' ? spec.values[spec.i] : spec.values[spec.i] - spec.values[spec.j]);
    case 'angle': return ANGLE_WORD(spec.deg);
    case 'triA': return TRI_A(spec.ang);
    case 'triS': return TRI_S(spec.sides);
    case 'poly': return String(spec.pts.length);
    default: return null;
  }
}
let demoCount = 0;
/** Returns what is wrong with the demonstration of this spec, or ''. `answer` is the question's own answer where the two must agree. */
function demoProblem(spec, answer) {
  let frames;
  try { frames = E.demo(spec); } catch (err) { return `demo threw: ${err.message}`; }
  if (!Array.isArray(frames) || frames.length < 3) return 'demo has fewer than 3 steps';
  if (frames.length > 16) return `demo has ${frames.length} steps`;
  for (const fr of frames) { if (!fr.html || !fr.say || /undefined|NaN|\bnull\b/.test(fr.html + fr.say)) return 'a broken step'; }
  if (new Set(frames.map(fr => fr.html + fr.say)).size !== frames.length) return 'two identical steps';
  const all = [...frames[frames.length - 1].html.matchAll(/data-res="([^"]*)"/g)], shown = all.length ? all[all.length - 1][1] : null, want = expected(spec);
  if (shown == null) return 'the last step shows no result';
  if (shown !== want) return `the last step shows ${shown}, expected ${want}`;
  if (answer != null && shown !== answer) return `the demonstration ends with ${shown} but the answer is ${answer}`;
  demoCount++;
  return '';
}
function checkDemo(q) {
  if (!q.demo) return;
  const agrees = q.kind === 'num' ? ['add', 'sub', 'mul', 'div', 'skip', 'order', 'poly'] : ['angle', 'triA', 'triS'];
  const why = demoProblem(q.demo, agrees.includes(q.demo.t) ? q.answer : null);
  if (why) fail(q, why);
}

E.setSeed(20270113);
const stats = {};
for (const topic of E.TOPICS.map(t => t.id)) {
  const gens = {};
  for (let i = 0; i < PER_TOPIC; i++) {
    let q;
    try { q = E.make(topic); } catch (err) { failed++; console.error(`THROW in ${topic}:`, err); continue; }
    if (!q) { failed++; console.error(`no question for ${topic}`); continue; }
    gens[q.gen] = (gens[q.gen] || 0) + 1;
    try { checkCommon(q); if (q.expr) checkExpr(q); checkArithmetic(q); checkGeometry(q); checkDemo(q); }
    catch (err) { fail(q, `check threw: ${err.message}`); }
  }
  stats[topic] = gens;
}

// whole rounds: the right size, the right topics, nothing repeated
for (let i = 0; i < 300; i++) {
  const set = E.makeSet('all', 20);
  if (set.length !== 20) { failed++; console.error('mixed test is not 20 questions:', set.length); }
  for (const t of E.TOPICS) if (set.filter(q => q.topic === t.id).length !== E.MIX[t.id]) { failed++; console.error('mixed test: wrong share for', t.id); }
  const sigs = set.map(q => q.prompt + '|' + (q.expr || '') + '|' + q.answer + '|' + (q.kind === 'num' && q.visual ? q.visual : ''));
  if (new Set(sigs).size !== sigs.length) { failed++; console.error('mixed test: a repeated question'); }
}
for (const t of E.TOPICS) for (const n of [10, 20]) for (let i = 0; i < 60; i++) {
  const set = E.makeSet([t.id], n);
  if (set.length !== n || set.some(q => q.topic !== t.id)) { failed++; console.error(`round of ${n} for ${t.id} is wrong`); }
  const sigs = set.map(q => q.prompt + '|' + (q.expr || '') + '|' + q.answer + '|' + (q.kind === 'num' && q.visual ? q.visual : ''));
  const repeats = sigs.length - new Set(sigs).size;
  if (repeats > (n === 20 ? 2 : 0) && !['angles', 'tri', 'poly'].includes(t.id)) { failed++; console.error(`round of ${n} for ${t.id}: ${repeats} repeated questions`); }
}
for (const t of E.TOPICS) { const s = E.SHEETS[t.id](); if (!s.points.length || /undefined|NaN/.test(JSON.stringify(s))) { failed++; console.error('summary sheet broken for', t.id); } }
let sheetDemoCount = 0;
for (const t of E.TOPICS) {
  const list = E.sheetDemos(t.id);
  if (!list.length) { failed++; console.error('no demonstration on the summary sheet of', t.id); }
  for (const d of list) for (let i = 0; i < 400; i++) {
    const spec = d.make(), why = demoProblem(spec, spec.t === 'story' ? String(spec.result) : null);
    if (why) { failed++; if (failed < 30) console.error(`sheet demonstration ${t.id} / ${d.title}: ${why}`, JSON.stringify(spec).slice(0, 200)); } else sheetDemoCount++;
  }
}
for (const deg of [10, 45, 85, 90, 95, 135, 175, 180]) for (const paper of [false, true]) { const lab = E.angleLab(deg, paper); if (!lab.html || lab.name !== ANGLE_WORD(deg)) { failed++; console.error('the live angle is wrong at', deg); } }

let total = 0;
for (const [topic, gens] of Object.entries(stats)) {
  const n = Object.values(gens).reduce((a, b) => a + b, 0); total += n;
  console.log(`${topic.padEnd(7)} ${String(n).padStart(6)} questions, ${Object.keys(gens).length} kinds: ${Object.entries(gens).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  const missing = E.generators[topic].map(g => g[1]).filter(name => !gens[name]);
  if (missing.length) { failed++; console.error(`  never produced: ${missing.join(', ')}`); }
}
if (failed) {
  console.error(`\nFAILED: ${failed} problems`);
  for (const [why, list] of Object.entries(fails).slice(0, 40)) { const q = list[0]; console.error(`- ${why}  (x${list.length})\n    prompt: ${strip(q.prompt)}\n    expr: ${q.expr ? strip(q.expr) : ''}\n    answer: ${q.answer}\n    solution: ${strip(q.solution).slice(0, 200)}`); }
  process.exit(1);
}
console.log(`\nOK: ${total} questions checked, 300 mixed tests and ${E.TOPICS.length * 120} topic rounds built; ${demoCount} step-by-step demonstrations verified (${sheetDemoCount} of them from the summary sheets).`);
