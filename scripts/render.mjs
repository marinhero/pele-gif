#!/usr/bin/env node
// Mermaid -> animated GIF sized for a Google Docs page. Needs only Node: no browser, no ffmpeg. See ../SKILL.md.
import { parseArgs } from 'node:util';
import fs from 'node:fs'; import path from 'node:path';
import { PAGES, encodeGif, extract, scene, tooBig } from './core.mjs';

const USAGE = 'render.mjs <file.mmd|file.md|-> ... [-o DIR] [--page portrait|landscape] [--title TEXT] [--speed N] [--plays N] [--pause SECONDS] [--panel|--no-panel] [--still]';
const quit = (text, code = 2) => { (code ? console.error : console.log)(text); process.exit(code); };
let o, positionals;
try {
  ({ values: o, positionals } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string', short: 'o', default: '.' }, page: { type: 'string', default: 'portrait' }, title: { type: 'string', default: '' }, speed: { type: 'string', default: '1' }, plays: { type: 'string', default: '1' }, pause: { type: 'string' },
    still: { type: 'boolean' }, panel: { type: 'boolean' }, 'no-panel': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } }));
} catch (e) { quit(`${e.message}\n${USAGE}`); }
if (o.help) quit(USAGE, 0);
if (!positionals.length) quit(USAGE);
const page = Object.hasOwn(PAGES, o.page) && PAGES[o.page], speed = +o.speed, plays = o.plays.trim() ? +o.plays : NaN, pause = o.pause === undefined ? undefined : o.pause.trim() ? +o.pause : NaN;
if (!page) quit('--page must be portrait or landscape');
if (!(speed >= 0.1 && speed <= 20)) quit('--speed must be a number from 0.1 to 20');
if (!(Number.isInteger(plays) && plays >= 0 && plays <= 1000)) quit('--plays must be a whole number from 0 (for ever) to 1000');
if (pause !== undefined && !(pause >= 0.1 && pause <= 600)) quit('--pause must be a number of seconds from 0.1 to 600');
if (o.panel && o['no-panel']) quit('Use --panel or --no-panel, not both');

const jobs = [], used = new Set();
for (const f of positionals) {
  let text; try { text = fs.readFileSync(f === '-' ? 0 : f, 'utf8'); } catch (e) { console.error(`${f}: ${e.code === 'ENOENT' ? 'file not found' : e.message}`); process.exitCode = 1; continue; }
  const base = f === '-' ? 'diagram' : path.basename(f).replace(/\.[^.]+$/, '') || 'diagram', blocks = extract(text, f);
  if (!blocks.length) { console.error(`${f}: no mermaid blocks found`); process.exitCode = 1; }
  blocks.forEach((code, i) => { const b = base + (blocks.length > 1 ? `-${i + 1}` : ''); let n = b, k = 2; while (used.has(n.toLowerCase())) n = `${b}-${k++}`; used.add(n.toLowerCase()); /* macOS and Windows ignore case */ jobs.push({ code, name: n }); });
}
if (jobs.length) try { fs.mkdirSync(o.out, { recursive: true }); } catch (e) { quit(`-o ${o.out}: cannot create this folder (${e.code === 'EEXIST' || e.code === 'ENOTDIR' ? 'a file is in the way' : e.message})`, 1); }
for (const { code, name } of jobs) try {
  const s = scene(code, { page, title: o.title, panel: o.panel ? true : o['no-panel'] ? false : undefined }), out = path.resolve(o.out, name); let g;
  fs.writeFileSync(`${out}.png`, s.draw(s.steps.length, 1).asPng());
  if (!o.still) { g = await encodeGif(s, speed, { plays, pause }); fs.writeFileSync(`${out}.gif`, g.bytes); }
  const file = `${out}.${o.still ? 'png' : 'gif'}`, size = fs.statSync(file).size, mb = size / 1e6;
  console.log(`${file}\n  ${s.type} (${s.mode}), ${s.w}x${s.h}, ${g ? `${g.n} frames, ${g.total.toFixed(1)}s, ${plays ? `plays ${plays === 1 ? 'once' : `${plays} times`}` : 'loops'}` : 'still'}, ${mb.toFixed(2)} MB, smallest text ${s.minPt.toFixed(1)}pt at full page width`);
  for (const w of s.warn) console.log(`  WARN: ${w}`);
  if (tooBig(size, s.w, s.h)) { console.log('  FAIL: over the Google Docs limit (50 MB, 25 megapixels)'); process.exitCode = 1; }
  if (s.minPt < 7.5) console.log('  WARN: text will be hard to read in the doc. Try --page landscape, --no-panel, a top-down layout, shorter labels, or split the diagram.');
  if (g && pause !== undefined && plays === 1) console.log('  WARN: --pause has no effect on a GIF that plays once. Add --plays 0 to loop.');
  if (g?.total - g?.pause > 40) console.log('  WARN: long loop. Readers cannot pause a GIF, so consider --speed 1.5 or splitting it.');
} catch (e) { console.error(`${name}: ${e.message.split('\n').slice(0, 6).join('\n')}`); process.exitCode = 1; }
