// Puts the page together: src/page.html + style.css + engine.js + app.js -> index.html (one file, nothing external).
//   node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = name => fs.readFileSync(path.join(root, 'src', name), 'utf8');
const parts = { CSS: read('style.css'), ENGINE: read('engine.js'), APP: read('app.js') };
let page = read('page.html');
for (const [key, text] of Object.entries(parts)) {
  if (/<\/script/i.test(text) || /<\/style/i.test(text)) throw new Error(`${key} holds a closing tag that would end its block`);
  if (!page.includes(`/*__${key}__*/`)) throw new Error(`the template has no place for ${key}`);
  page = page.replace(`/*__${key}__*/`, () => text.trim());
}
if (/https?:\/\/(?!www\.w3\.org)/.test(page)) throw new Error('the page must not load anything from the network');
fs.writeFileSync(path.join(root, 'index.html'), page);
console.log(`index.html: ${(Buffer.byteLength(page) / 1024).toFixed(0)} KB`);
