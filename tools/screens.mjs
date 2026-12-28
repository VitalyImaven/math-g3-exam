// Narrow-screen audit of the practice page: at every width, on every kind of question, sheet and demonstration,
// nothing may reach outside the screen. Elements are measured one by one, so a clipping safety net cannot hide a fault.
//   node tools/screens.mjs [quick]
// Needs Playwright (npm i -D playwright) and Microsoft Edge. PW_FROM names a package.json next to a node_modules that has it.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(process.env.PW_FROM || path.join(process.cwd(), 'package.json'));
const { chromium } = require('playwright');

const base = pathToFileURL(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'index.html')).href;
const quick = process.argv[2] === 'quick';
const widths = quick ? [280, 320, 360, 412] : [280, 320, 360, 390, 430, 600, 768, 1024, 1366];
const scales = quick ? [100, 130] : [100, 130];

const measure = () => {
  const W = document.documentElement.clientWidth, out = [], inner = [];
  const clipped = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return p; } return null; };
  for (const el of document.querySelectorAll('#app *, .modal *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (r.right > W + 1.5 || r.left < -1.5) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      const box = clipped(el);
      if (box) { if (!inner.includes(box)) inner.push(box); continue; }
      if ([...out].some(o => o.el.contains(el))) continue;
      out.push({ el, over: Math.round(Math.max(r.right - W, -r.left)) });
    }
  }
  const name = el => { let s = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''); const card = el.closest('.card'); const chip = card && card.querySelector('.chip'); return s + (chip ? ` [${chip.textContent}]` : '') + ' «' + (el.textContent || '').replace(/\s+/g, ' ').slice(0, 50) + '»'; };
  const scrolling = inner.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => name(b) + ` (${b.scrollWidth}>${b.clientWidth})`);
  return { W, doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, out: out.slice(0, 6).map(o => `+${o.over}px ${name(o.el)}`), outCount: out.length, scrolling: [...new Set(scrolling)].slice(0, 6), scrollCount: scrolling.length };
};

const browser = await chromium.launch({ channel: 'msedge' });
let bad = 0, innerScroll = 0;
const report = (label, m) => {
  if (m.outCount || m.body > m.W + 1) { bad += Math.max(1, m.outCount); console.log(`FAULT ${label}: ${m.outCount} outside the screen (body ${m.body} > ${m.W})`); for (const o of m.out) console.log('    ' + o); }
  if (m.scrollCount) { innerScroll += m.scrollCount; console.log(`  inner scroll ${label}: ${m.scrollCount}`); for (const o of m.scrolling) console.log('    ' + o); }
};
for (const scale of scales) for (const width of widths) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  const open = async q => { await page.goto(base + q); if (scale !== 100) await page.addStyleTag({ content: `html{font-size:${scale}% !important}` }); await page.waitForTimeout(120); };
  const tag = `w${width} f${scale}`;
  await open('?gallery=all&n=' + (quick ? 2 : 4) + '&open=1'); report(`${tag} questions`, await page.evaluate(measure));
  await open('?gallery=demos'); report(`${tag} demonstrations`, await page.evaluate(measure));
  await open(''); report(`${tag} home`, await page.evaluate(measure));
  const n = await page.locator('.tcard').count();
  for (let i = 0; i < n; i++) {
    await open(''); await page.locator('.tcard').nth(i).click(); await page.waitForTimeout(60);
    if (scale !== 100) await page.addStyleTag({ content: `html{font-size:${scale}% !important}` });
    const tabs = await page.locator('.tab').count();
    for (let t = 0; t < Math.max(1, tabs); t++) {
      if (tabs) await page.locator('.tab').nth(t).click();
      for (let k = 0; k < 14; k++) { report(`${tag} sheet ${i} tab ${t} step ${k}`, await page.evaluate(measure)); const next = page.locator('[data-act="demo-next"]'); if (!(await next.count())) break; await next.click(); }
    }
  }
  // a short round with wrong answers, so hints, explanations and the end screen are measured too
  await open(''); await page.locator('[data-act="all"][data-mode="train"]').click();
  for (let k = 0; k < 20; k++) {
    for (let tries = 0; tries < 2; tries++) {
      if (await page.locator('.pad').count()) await page.locator('.key').first().click(); else if (await page.locator('.opt:not([disabled])').count()) await page.locator('.opt:not([disabled])').first().click();
      if (await page.locator('[data-act="check"]').count()) await page.locator('[data-act="check"]').click();
    }
    const more = page.locator('details.more summary'); if (await more.count()) await more.click();
    const show = page.locator('[data-act="demo-open"]'); if (await show.count()) await show.first().click();
    report(`${tag} round q${k}`, await page.evaluate(measure));
    await page.locator('[data-act="next"]').click();
  }
  await page.evaluate(() => document.querySelectorAll('details.rev').forEach(d => { d.open = true; }));
  report(`${tag} end of round`, await page.evaluate(measure));
  if (errors.length) { bad++; console.log(`ERRORS ${tag}:`, errors.slice(0, 3).join(' | ')); }
  await ctx.close();
  console.log(`done ${tag}`);
}
await browser.close();
console.log(bad ? `\nFAULTS: ${bad}` : `\nOK: nothing reaches outside the screen at ${widths.join(', ')} px` + (scales.length > 1 ? ' (also with text enlarged to 130%)' : '') + `; boxes that scroll inside themselves: ${innerScroll}`);
process.exit(bad ? 1 : 0);
