// Turns Mermaid source into animation frames and a GIF. render.mjs is the command line around it.
import { render as pele } from 'pele';
import { Resvg } from '@resvg/resvg-js';
import { DOMParser } from 'linkedom';
import { svgPathProperties } from 'svg-path-properties';
import gifenc from 'gifenc';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import v8 from 'node:v8'; import vm from 'node:vm';
const { GIFEncoder, quantize } = gifenc, need = createRequire(import.meta.url);

// Text area of a Letter page with 1in margins, in CSS px (96 per inch).
export const PAGES = { portrait: { w: 624, h: 850 }, landscape: { w: 864, h: 580 } };

// Each frame holds megabytes outside the JS heap. Node only frees them after a collection and a turn of the event loop.
v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc'), release = async () => { gc(); await new Promise(setImmediate); };

const HOT = '#1a73e8', FUTURE = 0.14, PAD = 14, SCALE = 2;
const THEME = { bg: '#ffffff', fg: '#202124', muted: '#5f6368', line: '#5f6368', surface: '#e8f0fe', 'surface-alt': '#f1f3f4', border: '#8ab4f8', accent: HOT, radius: '7px', font: 'Arimo',
  'series-1': '#8ab4f8', 'series-2': '#81c995', 'series-3': '#fdd663', 'series-4': '#f28b82', 'series-5': '#c58af9', 'series-6': '#78d9ec', 'series-7': '#fcad70', 'series-8': '#bdc1c6' };
const TINT = [['#e8f0fe', '#8ab4f8'], ['#e6f4ea', '#81c995'], ['#fef7e0', '#fdd663'], ['#fce8e6', '#f28b82'], ['#f3e8fd', '#c58af9'], ['#e4f7fb', '#78d9ec']];
// Arimo has the same letter widths as Arial. It ships with the skill, so output is the same on every system.
const fontFiles = ['400Regular/Arimo_400Regular.ttf', '700Bold/Arimo_700Bold.ttf'].map(f => need.resolve(`@expo-google-fonts/arimo/${f}`));
// Characters that XML can't hold, such as terminal colour codes in pasted text.
const clean = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
// The characters a font file can draw. Reads only its cmap tables, because fonts for Chinese run to many megabytes.
const drawable = new Map();
function charsIn(file) {
  if (drawable.has(file)) return drawable.get(file);
  const has = new Set(); drawable.set(file, has); let fd;
  try {
    fd = fs.openSync(file, 'r');
    const read = (at, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, at); return b; };
    const head = read(0, 12), faces = head.toString('latin1', 0, 4) === 'ttcf' ? head.readUInt32BE(8) : 0, starts = [0];
    if (faces) { const b = read(12, faces * 4); starts.length = 0; for (let i = 0; i < faces; i++) starts.push(b.readUInt32BE(i * 4)); }
    const seen = new Set();
    for (const start of starts) {
      const count = read(start + 4, 2).readUInt16BE(0), dir = read(start + 12, count * 16);
      for (let i = 0; i < count; i++) {
        const at = dir.readUInt32BE(i * 16 + 8); if (dir.toString('latin1', i * 16, i * 16 + 4) !== 'cmap' || seen.has(at)) continue;
        seen.add(at); readCmap(read(at, dir.readUInt32BE(i * 16 + 12)), has);
      }
    }
  } catch { /* unreadable or not a font: it draws nothing */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  return has;
}
function readCmap(b, has) {
  const u16 = o => b.readUInt16BE(o), u32 = o => b.readUInt32BE(o);
  for (let i = 0; i < u16(2); i++) {
    const platform = u16(4 + i * 8), t = u32(8 + i * 8); if (platform !== 0 && !(platform === 3 && u16(6 + i * 8) !== 0)) continue; // Unicode tables only
    if (u16(t) === 12) for (let g = 0; g < u32(t + 12); g++) { const o = t + 16 + g * 12, first = u32(o), glyph = u32(o + 8); for (let c = first; c <= u32(o + 4); c++) if (glyph + c - first) has.add(c); }
    else if (u16(t) === 4) {
      const n = u16(t + 6), ends = t + 14, begins = ends + n + 2, deltas = begins + n, offsets = deltas + n;
      for (let g = 0; g < n; g += 2) for (let c = u16(begins + g), shift = u16(offsets + g); c <= u16(ends + g) && c < 0xffff; c++) {
        const o = offsets + g + shift + (c - u16(begins + g)) * 2, glyph = shift ? (o + 1 < b.length ? u16(o) : 0) : c + u16(deltas + g) & 0xffff; if (glyph) has.add(c);
      }
    }
  }
}
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
// Characters in the text that the built-in font lacks. Invisible ones, such as joiners, don't count.
export const uncovered = text => [...new Set(text)].filter(c => !/[\p{Cc} \p{Default_Ignorable_Code_Point}]/u.test(c) && !charsIn(fontFiles[0]).has(c.codePointAt(0)));

// Those come from system fonts, picked by name: loading them all is slow, and macOS's
// LastResort font would win the fallback and draw every letter as a box.
let installed;
const systemFonts = () => {
  if (installed) return installed;
  const home = os.homedir(), dirs = ['/usr/share/fonts', '/usr/local/share/fonts', '/run/current-system/sw/share/X11/fonts', `${home}/.local/share/fonts`, `${home}/.fonts`, '/System/Library/Fonts', '/Library/Fonts', `${home}/Library/Fonts`, `${process.env.WINDIR || 'C:/Windows'}/Fonts`];
  const files = dirs.flatMap(d => { try { return fs.readdirSync(d, { recursive: true }).map(f => path.join(d, String(f))); } catch { return []; } }).filter(f => /\.(ttf|otf|ttc)$/i.test(f));
  const want = [/Arial Unicode|NotoSansCJK.*(Regular|VF)|NotoSansSC.*(Regular|VF)|DroidSansFallback|wqy|msyh\.|Hiragino Sans GB/i, /AppleSDGothic|malgun\.|NotoSansKR.*(Regular|VF)|Nanum.*Gothic\./i, /DejaVuSans\.|segoeui\.|NotoSans-?Regular|NotoSans\[/i, /Noto(Sans|Naskh)Arabic.*(Regular|VF|\[)|GeezaPro/i, /NotoSansHebrew.*(Regular|VF|\[)|ArialHB/i, /NotoSansDevanagari.*(Regular|VF|\[)|Kohinoor\.|Nirmala/i, /NotoSansThai.*(Regular|VF|\[)|Thonburi/i];
  const usual = want.map(w => files.find(f => w.test(path.basename(f)))).filter(Boolean);
  return installed = { usual, noto: files.filter(f => /^Noto(?!.*(Emoji|Bold|Italic|Light|Thin|Black|Medium|Condensed))/i.test(path.basename(f)) && !usual.includes(f)) };
};
// Only the fonts that are needed, and the characters that none of them can draw.
function fontsFor(chars) {
  const left = new Set(chars), files = [];
  const take = f => { const has = charsIn(f), hits = [...left].filter(c => has.has(c.codePointAt(0))); if (hits.length) files.push(f); for (const c of hits) left.delete(c); };
  if (left.size) systemFonts().usual.forEach(take);
  if ([...left].some(c => !EMOJI.test(c))) systemFonts().noto.forEach(take);
  return { files, left: [...left] };
}
const LETTERS = new Intl.Segmenter();
const raster = (svg, extra) => new Resvg(svg, { background: '#ffffff', font: { fontFiles: [...fontFiles, ...extra], loadSystemFonts: false, defaultFontFamily: 'Arimo', sansSerifFamily: 'Arimo' } });

// The rasteriser doesn't know CSS variables, so fill them in first. Only inside tags: a label may talk about var(--x).
export function flatten(svg) {
  const vars = Object.fromEntries(Object.entries(THEME).map(([k, v]) => [`--pele-${k}`, v]));
  const fill = s => { for (let i = 0; i < 12 && s.includes('var('); i++) s = s.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g, (_, n, d) => vars[n] ?? d ?? ''); return s; };
  for (const m of (svg.match(/<svg[^>]*?style="([^"]*)"/)?.[1] || '').matchAll(/(--_\w+):((?:[^;()]|\((?:[^()]|\([^()]*\))*\))*)/g)) vars[m[1]] = fill(m[2]);
  return svg.replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, fill).replace(/style="rx:([\d.]+)(?:px)?;?"/g, 'rx="$1"');
}

// Bounding boxes, from the few shapes Pele draws. Groups only ever use translate().
const num = (e, a) => +(e.getAttribute(a) || 0);
function origin(e) { let x = 0, y = 0; for (; e?.getAttribute; e = e.parentNode) { const m = (e.getAttribute('transform') || '').match(/translate\(\s*([-\d.]+)[ ,]*([-\d.]*)/); if (m) { x += +m[1]; y += +(m[2] || 0); } } return [x, y]; }
function box(e) {
  let b = [Infinity, Infinity, -Infinity, -Infinity]; const add = (x, y) => { b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; };
  for (const s of [e, ...e.querySelectorAll('*')]) {
    const [ox, oy] = origin(s), t = s.tagName.toLowerCase(), at = (x, y) => add(x + ox, y + oy);
    if (t === 'rect') { at(num(s, 'x'), num(s, 'y')); at(num(s, 'x') + num(s, 'width'), num(s, 'y') + num(s, 'height')); }
    else if (t === 'circle' || t === 'ellipse') { const rx = num(s, 'r') || num(s, 'rx'), ry = num(s, 'r') || num(s, 'ry'); at(num(s, 'cx') - rx, num(s, 'cy') - ry); at(num(s, 'cx') + rx, num(s, 'cy') + ry); }
    else if (t === 'polygon' || t === 'polyline') { const p = (s.getAttribute('points') || '').match(/-?[\d.]+/g) || []; for (let i = 0; i + 1 < p.length; i += 2) at(+p[i], +p[i + 1]); }
    else if (t === 'line') { at(num(s, 'x1'), num(s, 'y1')); at(num(s, 'x2'), num(s, 'y2')); }
    else if (t === 'path') { const p = new svgPathProperties(s.getAttribute('d')), L = p.getTotalLength(); for (let i = 0; i <= 16; i++) { const q = p.getPointAtLength(L * i / 16); at(q.x, q.y); } }
  }
  return b;
}
const gap = (b, x, y) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
const toBorder = (b, x, y) => gap(b, x, y) || Math.min(x - b[0], b[2] - x, y - b[1], b[3] - y);

// Notes that only this tool reads: %% why, %% set name = value, %% takes n (sequence diagrams), and %% final.
// Yields [kind, text, whether it belongs to the finished diagram]. Everything else is a 'line', and ';' ends one just as a new line does.
function* statements(code) {
  let final = false, prose = false;
  for (const raw of code.replace(/^\s*---\n[\s\S]*?\n[ \t]*---[ \t]*\n/, '').split('\n')) {
    const l = raw.trim(), x = l.match(/^%%\s*(final|why|set|takes)(?:\s+(.*))?$/);
    if (prose || /^accDescr\s*\{/i.test(l)) { prose = !l.includes('}'); continue; }
    if (x?.[1] === 'final') { final = true; yield ['final', x[2] || '', true]; }
    else if (x) { if (x[2]) yield [x[1], x[2], final]; }
    else if (l && !l.startsWith('%%')) { final = false; for (const part of l.replace(/#\w+;/g, ' ').split(';')) yield ['line', part.trim(), false]; } // #35; is a character
  }
}
const pair = text => { const q = text.match(/^(.+?)\s*=\s*(.+)$/); return q ? [[q[1], q[2]]] : []; };
// Lines whose text may hold an arrow and a colon without being a message.
const KEYWORD = /^(participant|actor|create|destroy|loop|alt|else|opt|par|par_over|and|critical|option|break|rect|box|end|title|accTitle|accDescr|autonumber|activate|deactivate|(links?|properties|details)(?!\s+[-<(/\\]))(?=[\s:]|$)/i;
const ARROW = /^[^:]*?(--?(>|[x)]|\|[\\/]|\\\\|\/\/)|(\/\||\\\||\/\/|\\\\)-)[^:]*:/;

export function readNotes(code) {
  const list = [];
  for (const [kind, text, final] of statements(code)) {
    const e = list.at(-1);
    if (kind === 'line') { if (/^note\s/i.test(text) || (!text.startsWith('%%') && !KEYWORD.test(text) && ARROW.test(text))) list.push({ set: [] }); }
    else if (final || !e) continue;
    else if (kind === 'why') e.why = text;
    else if (kind === 'takes') e.takes = Math.min(Math.max(+text || 1, 0.3), 10);
    else e.set.push(...pair(text));
  }
  return list;
}

// What the finished diagram says, in any diagram with steps: %% final HEADING, then optional why and set lines.
export function readFinal(code) {
  let out = null;
  for (const [kind, text, final] of statements(code)) {
    if (kind === 'final') out = { title: text || 'Final state', set: [] };
    else if (final && kind === 'why') out.why = text;
    else if (final && kind === 'set') out.set.push(...pair(text));
  }
  return out;
}

function layout(code, page) {
  const opts = { fontFamily: 'Arimo', fontSize: 16 }, plain = pele(code, opts);
  if (plain.type !== 'sequence') return plain;
  // Long messages push participants apart and shrink the text, so wrap them when that ends up larger on the page.
  const fit = r => Math.min(1.2, (page.w - 2 * PAD) / r.width, (page.h - 90) / r.height);
  try { const w = pele(code.replace(/^(---\n[\s\S]*?\n---\n)?/, m => `${m}%%{init:{"sequence":{"wrap":true}}}%%\n`), opts); return fit(w) > fit(plain) * 1.03 ? w : plain; } catch { return plain; }
}

// panel: true, false, or undefined to show it only when the source has %% notes.
export function scene(code, { page = PAGES.portrait, title: heading = '', panel: wanted } = {}) {
  code = clean(code); heading = clean(heading);
  const r = layout(code, page), warn = [];
  const doc = new DOMParser().parseFromString(flatten(r.svg), 'image/svg+xml'), root = doc.documentElement;
  const all = (s, e = root) => [...e.querySelectorAll(s)], set = (e, a) => { for (const k in a) a[k] === null ? e.removeAttribute(k) : e.setAttribute(k, a[k]); };
  const steps = [], labels = new Map(); for (const l of all('.pele-edge-label')) { const k = l.getAttribute('data-id'); labels.set(k, [...(labels.get(k) || []), l]); }
  const edge = g => { const p = all('path', g).find(q => !(q.getAttribute('class') || '').includes('pele-marker')); return p ? { line: p, prop: new svgPathProperties(p.getAttribute('d')) } : {}; };
  const edges = all('.pele-edges > .pele-edge'), nodes = all('.pele-nodes > .pele-node'), groups = all('.pele-clusters > .pele-cluster');
  if (r.type === 'pie') for (const t of all('text')) t.setAttribute('fill', THEME.fg); // white is unreadable on pastel slices
  for (const g of all('.pele-lifelines')) g.setAttribute('stroke', '#dadce0');
  // Names for the panel: "Database to API: no".
  const say = e => (e ? [...(e.querySelectorAll('tspan').length ? e.querySelectorAll('tspan') : [e])].map(q => q.textContent.trim()).filter(Boolean).join(' ') : '');
  const label = g => (labels.get(g.getAttribute('data-id')) || []).map(l => all('text', l).map(say).join(' ')).join(' ');
  // A group's title is a separate element when an arrow crosses it.
  const titles = new Map(all('.pele-cluster-title').map(t => [t.getAttribute('data-id'), t])), titleOf = n => (groups.includes(n) && titles.get(n.getAttribute('data-id'))) || null;
  const called = n => { const c = n.getAttribute('class') || ''; return /state-start/.test(c) ? 'Start' : /state-end/.test(c) ? 'End' : say(n.querySelector('.pele-label, .pele-cluster-label') || titleOf(n)?.querySelector('.pele-cluster-label')) || n.getAttribute('data-id') || ''; };
  const title = (a, b, l) => `${a === b ? a : `${a} to ${b}`}${l ? `: ${l}` : ''}`;
  const noted = [...statements(code)].some(([kind, , final]) => !final && /^(why|set|takes)$/.test(kind));
  let mode = 'wipe';
  if (r.type === 'sequence' && (edges.length || all('.pele-note').length)) {
    mode = 'sequence';
    const ids = [...new Set(all('.pele-lifeline').map(e => e.getAttribute('data-id')))];
    // One soft colour per participant, so a reader can follow who is talking.
    for (const n of all('.pele-actor')) { const c = TINT[Math.max(0, ids.indexOf(n.getAttribute('data-id'))) % TINT.length]; for (const s of all('rect, circle, path, line', n)) { if (s.tagName.toLowerCase() === 'rect' || s.getAttribute('fill') !== 'none') s.setAttribute('fill', c[0]); s.setAttribute('stroke', c[1]); } }
    for (const s of all('.pele-note rect')) set(s, { fill: '#fef7e0', stroke: '#fdd663' });
    for (const f of all('.pele-frame')) for (const s of all('rect, path', f)) if (s.getAttribute('stroke') !== 'none') s.setAttribute('stroke', '#bdc1c6');
    for (const f of all('.pele-frame rect')) if (f.getAttribute('fill') === THEME.surface) f.setAttribute('fill', '#f1f3f4');
    // Pele numbers messages and notes in source order: i0, i1, ...
    const order = e => +(e.getAttribute('data-id') || '').replace(/\D/g, ''), main = [...edges, ...all('.pele-note')].sort((a, b) => order(a) - order(b)), notes = readNotes(code);
    const lanes = all('.pele-lifeline').map(l => ({ x: +l.getAttribute('d').match(/M\s*(-?[\d.]+)/)[1], id: l.getAttribute('data-id') }));
    const names = new Map(all('.pele-actor').map(n => [n.getAttribute('data-id'), called(n)])), lane = x => names.get(lanes.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).id);
    const match = notes.length === main.length; if (!match && noted) warn.push('could not line up the %% why/set/takes comments with the messages, so they were left out.');
    const extra = [...all('.pele-frame'), ...all('.pele-activation'), ...all('.pele-rects > *')].map(e => ({ e, y: box(e)[1] }));
    main.forEach((g, i) => {
      const e = g.getAttribute('class').includes('pele-edge') ? edge(g) : {}, bottom = box(g)[3];
      // Frames and activation bars appear along with the first message below their top edge.
      const also = extra.filter(x => !x.used && (x.y <= bottom + 1 || i === main.length - 1)).map(x => (x.used = 1, x.e));
      steps.push({ els: [g, ...(labels.get(g.getAttribute('data-id')) || []), ...also], ...e, ...(match ? notes[i] : {}),
        title: e.prop ? title(lane(e.prop.getPointAtLength(0).x), lane(e.prop.getPointAtLength(e.prop.getTotalLength()).x), label(g)) : `Note: ${say(g.querySelector('text'))}` });
    });
  } else if (edges.length && nodes.length) {
    mode = 'graph';
    const boxes = new Map([...nodes, ...groups].map(n => [n, box(n)])), seen = new Set();
    // An arrow ends at a group's border, or at a box inside it.
    const near = (x, y) => [...boxes].map(([n, b]) => [n, groups.includes(n) ? toBorder(b, x, y) + 2 : gap(b, x, y)]).sort((a, b) => a[1] - b[1])[0][0];
    const withTitles = list => list.flatMap(n => titleOf(n) ? [n, titleOf(n)] : [n]);
    const show = n => { if (seen.has(n)) return []; seen.add(n); const b = boxes.get(n); return withTitles([n, ...groups.filter(c => { const q = boxes.get(c); return !seen.has(c) && b[0] >= q[0] - 1 && b[1] >= q[1] - 1 && b[2] <= q[2] + 1 && b[3] <= q[3] + 1 && seen.add(c); })]); };
    // Follow edges in the order they were written, because that is the author's own telling.
    for (const g of edges) {
      const e = edge(g); if (!e.line) continue;
      const [ox, oy] = origin(e.line), a = e.prop.getPointAtLength(0), b = e.prop.getPointAtLength(e.prop.getTotalLength()), from = near(a.x + ox, a.y + oy), to = near(b.x + ox, b.y + oy);
      const first = show(from); if (first.length) steps.push({ els: first, node: from, takes: 0.6, title: called(from) });
      steps.push({ els: [g, ...(labels.get(g.getAttribute('data-id')) || [])], ...e, late: show(to), node: to, title: title(called(from), called(to), label(g)) });
    }
    const rest = [...nodes, ...groups].filter(n => !seen.has(n)); if (rest.length) steps.push({ els: withTitles(rest), takes: 0.6, title: rest.map(called).join(', ') });
  }
  if (!steps.length) for (let i = 0; i < 24; i++) steps.push({ els: [] });
  if (noted && mode !== 'sequence') warn.push('%% why, set and takes work in sequence diagrams only, so they were left out.');

  const text = (t, x, y, size, color, more = '') => `<text x="${x}" y="${y}" font-family="Arimo" font-size="${size}" fill="${color}" ${more}>${esc(t)}</text>`;

  // The panel: current step and reason on the left, every state value on the right.
  const final = readFinal(code), said = final ? [...steps, final] : steps;
  const panel = mode !== 'wipe' && wanted !== false && (wanted || !!final || steps.some(s => s.why || s.set?.length));
  if ((wanted || final) && mode === 'wipe') warn.push('this diagram type has no steps, so it has no panel. --panel and %% final have no effect.');

  const words = [heading, ...all('text').map(t => t.textContent), ...(panel ? said.flatMap(s => [s.title, s.why || '', ...(s.set || []).flat()]) : [])].join('');
  const { files: extra, left } = fontsFor(uncovered(words)), boxed = left.filter(c => !EMOJI.test(c) && c.trim());
  if (boxed.length) warn.push(`no font was found for these characters, so they come out as boxes: ${boxed.slice(0, 10).join(' ')}${boxed.length > 10 ? ' and more' : ''}. Install Noto fonts that have them (for example Noto Sans CJK), or use words instead.`);
  if (left.some(c => EMOJI.test(c))) warn.push('emoji cannot be drawn, so they come out blank or as a box. Use words instead.');
  const widths = new Map(), width = (t, size, bold) => { const k = `${size}${bold}${t}`; if (!widths.has(k)) widths.set(k, raster(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="60"><text x="0" y="40" font-family="Arimo" font-size="${size}"${bold ? ' font-weight="700"' : ''}>${esc(t)}</text></svg>`, extra).innerBBox()?.width || 0); return widths.get(k); };
  // Cuts t after as many letters as fit, with `end` added. A letter can be several code points.
  const cutAt = (t, size, max, bold, end = '') => { const letters = [...LETTERS.segment(t)].map(s => s.segment); let lo = 0, hi = letters.length; while (lo < hi) { const mid = lo + hi + 1 >> 1; if (width(letters.slice(0, mid).join('') + end, size, bold) <= max) lo = mid; else hi = mid - 1; } return letters.slice(0, lo).join(''); };
  const clip = (t, size, max, bold) => (width(t, size, bold) <= max + .5 ? t : `${cutAt(t, size, max, bold, '…').trimEnd()}…`);
  const wrap = (t, size, max, lines, bold) => {
    const out = [''];
    for (let w of t.split(/\s+/)) {
      const next = out.at(-1) ? `${out.at(-1)} ${w}` : w;
      if (width(next, size, bold) <= max) { out[out.length - 1] = next; continue; }
      if (width(w, size, bold) <= max) { out.push(w); continue; }
      // Longer than a line, such as a URL or Chinese text: fill this line, then carry on.
      for (w = next; out.length <= lines && width(w, size, bold) > max; out.push('')) { const part = cutAt(w, size, max, bold) || w.slice(0, 1); out[out.length - 1] = part; w = w.slice(part.length).trimStart(); }
      out[out.length - 1] = w;
      if (out.length > lines) break;
    }
    if (out.length > lines) { out.length = lines; out[lines - 1] = clip(`${out[lines - 1]}…`, size, max, bold); }
    return out;
  };
  const W = page.w, head = heading ? wrap(heading, 18, W - 2 * PAD, 2, true) : [];
  const top = PAD + (head.length ? head.length * 23 + 8 : 0), states = new Map(); said.forEach(s => s.set?.forEach(([n, v]) => states.set(n, [...(states.get(n) || []), v])));
  // A long table must not push the diagram off the page: it keeps its full size, or two fifths of the page if it is larger.
  const least = Math.min(r.height * Math.min(1.2, (W - 2 * PAD) / r.width), page.h * .4), fits = Math.max(1, Math.floor((page.h - top - PAD - 24 - least) / 21));
  if (panel && states.size > fits) { warn.push(`only the first ${fits} of ${states.size} state values fit below the diagram. Use fewer %% set names${page.h < PAGES.portrait.h ? ', or --page portrait' : ''}.`); for (const n of [...states.keys()].slice(fits)) states.delete(n); }
  const cols = [Math.min(W * .22, Math.max(0, ...[...states.keys()].map(n => width(n, 14)))), Math.min(W * .22, Math.max(0, ...[...states.values()].flat().map(v => width(v, 14, true))))];
  const table = states.size ? cols[0] + 16 + cols[1] : 0, tx = W - PAD - table, room = W - 2 * PAD - (table ? table + 28 : 0);
  if (panel) for (const s of said) { s.head = wrap(s.title || '', 16, room, 2, true); s.body = s.why ? wrap(s.why, 14.5, room, 3) : []; }
  const foot = panel ? 24 + Math.max(states.size * 21, ...said.map(s => s.head.length * 21 + s.body.length * 19)) : 0;
  // Fit to the printed page: never wider or taller than the text area, and never blown up.
  const k = Math.min(1.2, (W - 2 * PAD) / r.width, (page.h - top - foot - PAD) / r.height), H = Math.ceil(top + r.height * k + foot + PAD), base = top + r.height * k;
  const trail = {}, make = (tag, a) => { const e = doc.createElementNS('http://www.w3.org/2000/svg', tag); set(e, a); return e; };
  trail.path = make('path', { fill: 'none', stroke: HOT, 'stroke-width': 2.5, 'stroke-linecap': 'round' }); trail.dot = make('circle', { r: 5.5, fill: HOT, stroke: '#ffffff', 'stroke-width': 2 });
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}">${head.map((t, i) => text(t, PAD, PAD + 16 + i * 23, 18, THEME.fg, 'font-weight="700"')).join('')}<g transform="translate(${(W - r.width * k) / 2},${top}) scale(${k})" font-family="Arimo" font-size="16" fill="${THEME.fg}">`;
  const ease = p => p < .5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2;
  let ring;

  // step === steps.length means finished: everything drawn, nothing highlighted.
  function svg(step, p) {
    if (mode !== 'wipe') p = ease(p); let over = '';
    trail.path.remove(); trail.dot.remove(); if (ring) { set(ring.e, ring.was); ring = null; }
    if (mode === 'wipe') { const f = Math.min(1, (step + p) / steps.length); if (f < 1) over = r.width > r.height ? `<rect x="${r.width * f}" y="-1" width="${r.width}" height="${r.height + 2}" fill="#ffffff"/>` : `<rect x="-1" y="${r.height * f}" width="${r.width + 2}" height="${r.height}" fill="#ffffff"/>`; }
    steps.forEach((s, i) => {
      const now = i === step, fade = (e, v) => set(e, { opacity: v >= 1 ? null : +v.toFixed(3) });
      s.els.forEach(e => fade(e, i < step ? 1 : now ? FUTURE + (1 - FUTURE) * Math.min(1, p * 2.5) : FUTURE));
      s.late?.forEach(e => fade(e, i < step ? 1 : now ? Math.max(FUTURE, (p - .7) / .3) : FUTURE));
      if (!now) return;
      if (s.line) {
        const L = s.prop.getTotalLength(), at = s.prop.getPointAtLength(L * p);
        set(trail.path, { d: s.line.getAttribute('d'), 'stroke-dasharray': `${L * p} ${L + 9}` }); s.line.parentNode.append(trail.path);
        if (p < 1) { set(trail.dot, { cx: at.x, cy: at.y }); s.line.parentNode.append(trail.dot); }
      }
      const e = s.node && (!s.line || p > .85) && s.node.querySelector('rect, polygon, circle, path');
      if (e) { ring = { e, was: { stroke: e.getAttribute('stroke'), 'stroke-width': e.getAttribute('stroke-width') } }; set(e, { stroke: HOT, 'stroke-width': 2.5 }); }
    });
    let strip = '';
    if (panel) {
      const done = step >= steps.length, s = done && final ? final : steps[Math.min(step, steps.length - 1)], y = base + 24, now = new Map();
      steps.forEach((q, i) => { if (i < step || (i === step && p >= 1)) q.set?.forEach(([n, v]) => now.set(n, [v, i === step])); });
      if (done) final?.set.forEach(([n, v]) => now.set(n, [v, now.get(n)?.[0] !== v]));
      strip = `<path d="M${PAD},${base + 12}H${W - PAD}" stroke="#dadce0"/>`
        + s.head.map((q, i) => text(q, PAD, y + 14 + i * 21, 16, THEME.fg, 'font-weight="700"')).join('')
        + s.body.map((q, i) => text(q, PAD, y + 14 + s.head.length * 21 + i * 19, 14.5, THEME.muted)).join('')
        + [...states.keys()].map((n, i) => { const [v, hot] = now.get(n) || ['-']; return text(clip(n, 14, cols[0]), tx, y + 13 + i * 21, 14, THEME.muted) + text(clip(v, 14, cols[1], true), tx + cols[0] + 16, y + 13 + i * 21, 14, hot ? HOT : THEME.fg, 'font-weight="700"'); }).join('');
    }
    return `${open}${root.innerHTML}${over}</g>${strip}</svg>`;
  }
  const sizes = all('text').map(t => { for (let e = t; e?.getAttribute; e = e.parentNode) if (e.getAttribute('font-size')) return parseFloat(e.getAttribute('font-size')); return 16; });
  const draw = (step, p) => raster(svg(step, p), extra).render();
  return { svg, draw, steps, mode, panel, final, states: [...states.keys()], type: r.mermaidType, warn, w: W * SCALE, h: H * SCALE, minPt: Math.min(16, ...sizes) * k * 0.75 };
}

// plays: how many times to play before resting on the finished diagram, 0 for ever. pause: seconds to hold it each time.
export async function encodeGif(s, speed = 1, { plays = 1, pause = s.final && s.panel ? 4 : 2 } = {}) {
  const { w, h } = s, end = s.steps.length, gif = GIFEncoder();
  const pixels = (a, b) => { const p = s.draw(a, b).pixels; return new Uint32Array(p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength)); };
  // One palette for every frame: the most common colours exactly, the rest approximated.
  const count = new Map(), picks = [[end, 1], ...[0, .25, .5, .75, 1].map(f => [Math.min(end - 1, Math.floor(end * f)), .6])];
  for (const [a, b] of picks) for (const c of pixels(a, b)) count.set(c, (count.get(c) || 0) + 1);
  await release();
  const ranked = [...count].sort((a, b) => b[1] - a[1]).map(x => x[0]), rgb = c => [c & 255, c >> 8 & 255, c >> 16 & 255], rest = ranked.slice(96);
  const palette = ranked.slice(0, 96).map(rgb); if (rest.length) palette.push(...quantize(new Uint8Array(Uint32Array.from(rest).buffer), 128).map(c => c.slice(0, 3)));
  const clear = palette.length; palette.push([0, 0, 0]);
  const cache = new Map(), nearest = c => { let i = cache.get(c); if (i === undefined) { const [r, g, b] = rgb(c); let best = Infinity; for (let j = 0; j < clear; j++) { const q = palette[j], d = (q[0] - r) ** 2 + (q[1] - g) ** 2 + (q[2] - b) ** 2; if (d < best) { best = d; i = j; } } cache.set(c, i); } return i; };
  const repeat = plays === 0 ? 0 : plays === 1 ? -1 : plays - 1; // the file stores repeats after the first play; -1 leaves the field out, which means once
  let prev, n = 0, total = 0;
  const add = async (a, b, secs) => {
    const cur = pixels(a, b), idx = new Uint8Array(cur.length); let last = -1, li = 0;
    for (let i = 0; i < cur.length; i++) { const c = cur[i]; if (prev && prev[i] === c) idx[i] = clear; else { if (c !== last) { last = c; li = nearest(c); } idx[i] = li; } } // unchanged pixels stay transparent, which keeps files small
    gif.writeFrame(idx, w, h, { palette: prev ? undefined : palette, delay: Math.max(20, Math.round(secs * 100) * 10), repeat, transparent: !!prev, transparentIndex: clear, dispose: 1 });
    prev = cur; n++; total += secs; if (n % 4 === 0) await release();
  };
  // The finished diagram comes first: anything that keeps only one frame (print, PDF) still shows all of it.
  await add(end, 1, 1.5);
  if (s.mode === 'wipe') for (let j = 1, k = Math.max(4, Math.round(end / speed)); j <= k; j++) { const at = end * j / k, i = Math.ceil(at) - 1; await add(i, at - i, 0.08); }
  else for (const [i, q] of s.steps.entries()) {
    const k = Math.max(4, Math.round(9 * (q.takes || 1) / speed));
    for (let j = 1; j <= k; j++) await add(i, j / k, j < k ? 0.08 : (q.why ? 1.1 : 0.45) / speed);
  }
  await add(end, 1, pause); gif.finish();
  return { bytes: gif.bytes(), n, total, pause };
}

// What Google Docs accepts: 50 MB and 25 megapixels.
export const tooBig = (bytes, w, h) => bytes >= 50e6 || w * h >= 25e6;

// One diagram per file, or every mermaid block when the text is Markdown. Fences follow CommonMark: three or more
// backticks or tildes, closed by at least as many, and possibly inside a list or a quote.
const FENCE = /^((?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))*)[ \t]*(`{3,}(?=[^`]*$)|~{3,})[ \t]*(.*)$/, isMermaid = info => /^mermaid(?![\w-])/i.test(info);
export function extract(text, file = '') {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n'), found = []; if (lines.at(-1) === '') lines.pop();
  if (!/\.(md|markdown)$/i.test(file) && !lines.some(l => isMermaid(l.match(FENCE)?.[3] ?? ''))) return [text];
  let open = null;
  const close = () => { if (open?.mermaid) found.push(open.body.map(l => `${l}\n`).join('')); open = null; };
  for (const line of lines) {
    if (open) {
      const quote = line.match(new RegExp(`^(?:[ \\t]*>){${open.depth}} ?`)), l = open.depth ? line.slice(quote?.[0].length) : line;
      if (quote) { if (new RegExp(`^[ \\t]*${open.mark[0]}{${open.mark.length},}[ \\t]*$`).test(l)) close(); else open.body.push(l); continue; }
      close(); // the quote ended, and the block with it
    }
    const m = line.match(FENCE); if (m) open = { depth: m[1].split('>').length - 1, mark: m[2], mermaid: isMermaid(m[3]), body: [] };
  }
  close(); // a block that is never closed runs to the end
  return found;
}
