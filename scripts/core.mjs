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
const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
// Other scripts come from system fonts, picked by name: loading them all is slow, and macOS's
// LastResort font would win the fallback and draw every letter as a box.
const extraFonts = () => {
  const home = os.homedir(), dirs = ['/usr/share/fonts', '/usr/local/share/fonts', '/run/current-system/sw/share/X11/fonts', `${home}/.local/share/fonts`, `${home}/.fonts`, '/System/Library/Fonts', '/Library/Fonts', `${home}/Library/Fonts`, `${process.env.WINDIR || 'C:/Windows'}/Fonts`];
  const files = dirs.flatMap(d => { try { return fs.readdirSync(d, { recursive: true }).map(f => path.join(d, String(f))); } catch { return []; } }).filter(f => /\.(ttf|otf|ttc)$/i.test(f));
  const want = [/Arial Unicode|NotoSansCJK.*(Regular|VF)|NotoSansSC.*(Regular|VF)|DroidSansFallback|wqy|msyh\.|Hiragino Sans GB/i, /AppleSDGothic|malgun\.|NotoSansKR.*(Regular|VF)|Nanum.*Gothic\./i, /DejaVuSans\.|segoeui\.|NotoSans-?Regular|NotoSans\[/i, /Noto(Sans|Naskh)Arabic.*(Regular|VF|\[)|GeezaPro/i, /NotoSansHebrew.*(Regular|VF|\[)|ArialHB/i, /NotoSansDevanagari.*(Regular|VF|\[)|Kohinoor\.|Nirmala/i, /NotoSansThai.*(Regular|VF|\[)|Thonburi/i];
  return want.map(w => files.find(f => w.test(path.basename(f)))).filter(Boolean);
};
let extra;
const raster = (svg, system) => new Resvg(svg, { background: '#ffffff', font: { fontFiles: system ? [...fontFiles, ...(extra ??= extraFonts())] : fontFiles, loadSystemFonts: false, defaultFontFamily: 'Arimo', sansSerifFamily: 'Arimo' } });

// The rasteriser doesn't know CSS variables, so fill them in first.
export function flatten(svg) {
  const vars = Object.fromEntries(Object.entries(THEME).map(([k, v]) => [`--pele-${k}`, v]));
  const fill = s => { for (let i = 0; i < 12 && s.includes('var('); i++) s = s.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g, (_, n, d) => vars[n] ?? d ?? ''); return s; };
  for (const m of (svg.match(/<svg[^>]*?style="([^"]*)"/)?.[1] || '').matchAll(/(--_\w+):((?:[^;()]|\((?:[^()]|\([^()]*\))*\))*)/g)) vars[m[1]] = fill(m[2]);
  return fill(svg).replace(/style="rx:([\d.]+)(?:px)?;?"/g, 'rx="$1"');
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

// Notes that only this tool reads: %% why, %% set name = value, %% takes n (sequence diagrams).
export function readNotes(code) {
  const list = []; let final = false; // notes after %% final belong to the finished diagram
  for (const raw of code.split('\n')) {
    const l = raw.trim(); if (/^%%\s*final\b/.test(l)) { final = true; continue; } if (final && /^%%\s*(why|set|takes)\b/.test(l)) continue;
    if (l && !l.startsWith('%%')) final = false;
    const x = l.match(/^%%\s*(why|set|takes)\s+(.+)$/), e = list.at(-1);
    if (x && e) {
      e.used = true;
      if (x[1] === 'why') e.why = x[2];
      else if (x[1] === 'takes') e.takes = Math.min(Math.max(+x[2] || 1, 0.3), 10);
      else { const q = x[2].match(/^(.+?)\s*=\s*(.+)$/); if (q) e.set.push([q[1], q[2]]); }
    } else if (/^note\s/i.test(l) || (!l.startsWith('%%') && /^[^:]*?(<<)?--?(>>?|[x)])[^:]*:/.test(l))) list.push({ set: [] });
  }
  return list;
}

// What the finished diagram says, in any diagram with steps: %% final HEADING, then optional why and set lines.
export function readFinal(code) {
  let out = null, open = false;
  for (const raw of code.split('\n')) {
    const l = raw.trim(), f = l.match(/^%%\s*final\b\s*(.*)$/), x = l.match(/^%%\s*(why|set)\s+(.+)$/);
    if (f) { out = { title: f[1] || 'Final state', set: [] }; open = true; }
    else if (l && !l.startsWith('%%')) open = false;
    else if (open && x?.[1] === 'why') out.why = x[2];
    else if (open && x) { const q = x[2].match(/^(.+?)\s*=\s*(.+)$/); if (q) out.set.push([q[1], q[2]]); }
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
  const called = n => { const c = n.getAttribute('class') || ''; return /state-start/.test(c) ? 'Start' : /state-end/.test(c) ? 'End' : say(n.querySelector('.pele-label, .pele-cluster-label')) || n.getAttribute('data-id') || ''; };
  const title = (a, b, l) => `${a === b ? a : `${a} to ${b}`}${l ? `: ${l}` : ''}`;
  let mode = 'wipe';
  if (r.type === 'sequence' && edges.length) {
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
    const match = notes.length === main.length; if (!match && notes.some(n => n.used)) warn.push('could not line up the %% why/set/takes comments with the messages, so they were left out.');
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
    const near = (x, y) => [...boxes].map(([n, b]) => [n, gap(b, x, y) + (groups.includes(n) ? 2 : 0) + (groups.includes(n) && gap(b, x, y) === 0 ? 1e3 : 0)]).sort((a, b) => a[1] - b[1])[0][0];
    const show = n => { if (seen.has(n)) return []; seen.add(n); const b = boxes.get(n); return [n, ...groups.filter(c => { const q = boxes.get(c); return !seen.has(c) && b[0] >= q[0] - 1 && b[1] >= q[1] - 1 && b[2] <= q[2] + 1 && b[3] <= q[3] + 1 && seen.add(c); })]; };
    // Follow edges in the order they were written, because that is the author's own telling.
    for (const g of edges) {
      const e = edge(g); if (!e.line) continue;
      const [ox, oy] = origin(e.line), a = e.prop.getPointAtLength(0), b = e.prop.getPointAtLength(e.prop.getTotalLength()), from = near(a.x + ox, a.y + oy), to = near(b.x + ox, b.y + oy);
      const first = show(from); if (first.length) steps.push({ els: first, node: from, takes: 0.6, title: called(from) });
      steps.push({ els: [g, ...(labels.get(g.getAttribute('data-id')) || [])], ...e, late: show(to), node: to, title: title(called(from), called(to), label(g)) });
    }
    const rest = [...nodes, ...groups].filter(n => !seen.has(n)); if (rest.length) steps.push({ els: rest, takes: 0.6, title: rest.map(called).join(', ') });
  }
  if (!steps.length) for (let i = 0; i < 24; i++) steps.push({ els: [], takes: 0.15 });

  const system = /[^\u0000-\u052F\u1E00-\u1FFF\u2000-\u22FF]/.test(code + heading); // other scripts come from system fonts
  if (system && !(extra ??= extraFonts()).length) warn.push('this diagram uses characters outside the built-in font, and no system font for them was found. Install Noto fonts (for example Noto Sans CJK).');
  if (/\p{Extended_Pictographic}/u.test(code + heading)) warn.push('emoji cannot be drawn, so they come out blank or as a box. Use words instead.');
  const widths = new Map(), width = (t, size, bold) => { const k = `${size}${bold}${t}`; if (!widths.has(k)) widths.set(k, raster(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="60"><text x="0" y="40" font-family="Arimo" font-size="${size}"${bold ? ' font-weight="700"' : ''}>${esc(t)}</text></svg>`, system).innerBBox()?.width || 0); return widths.get(k); };
  const wrap = (t, size, max, lines, bold) => { const out = ['']; for (const w of t.split(/\s+/)) { const next = out.at(-1) ? `${out.at(-1)} ${w}` : w; if (width(next, size, bold) <= max || !out.at(-1)) out[out.length - 1] = next; else out.push(w); } if (out.length > lines) { out.length = lines; out[lines - 1] += '…'; } return out; };
  const text = (t, x, y, size, color, more = '') => `<text x="${x}" y="${y}" font-family="Arimo" font-size="${size}" fill="${color}" ${more}>${esc(t)}</text>`;

  // The panel: current step and reason on the left, every state value on the right.
  const final = readFinal(code), said = final ? [...steps, final] : steps;
  const panel = mode !== 'wipe' && wanted !== false && (wanted || !!final || steps.some(s => s.why || s.set?.length));
  if ((wanted || final) && mode === 'wipe') warn.push('this diagram type has no steps, so it has no panel. --panel and %% final have no effect.');
  const W = page.w, head = heading ? wrap(heading, 18, W - 2 * PAD, 2, true) : [];
  const top = PAD + (head.length ? head.length * 23 + 8 : 0), states = new Map(); said.forEach(s => s.set?.forEach(([n, v]) => states.set(n, [...(states.get(n) || []), v])));
  const clip = (t, size, max, bold) => { if (width(t, size, bold) <= max + .5) return t; while (t && width(`${t}…`, size, bold) > max) t = t.slice(0, -1); return `${t.trimEnd()}…`; };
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
    p = ease(p); let over = '';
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
  const draw = (step, p) => raster(svg(step, p), system).render();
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
  for (const [i, q] of s.steps.entries()) {
    const wipe = s.mode === 'wipe', k = wipe ? 1 : Math.max(4, Math.round(9 * (q.takes || 1) / speed));
    for (let j = 1; j <= k; j++) await add(i, j / k, j < k || wipe ? 0.08 : (q.why ? 1.1 : 0.45) / speed);
  }
  await add(end, 1, pause); gif.finish();
  return { bytes: gif.bytes(), n, total, pause };
}

// One diagram per file, or every ```mermaid block when the text is Markdown.
export function extract(text, file = '') {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!/\.(md|markdown)$/i.test(file) && !/^\s*```mermaid/m.test(text)) return [text];
  return [...text.matchAll(/^[ \t]*```mermaid[^\n]*\n([\s\S]*?)^[ \t]*```/gm)].map(m => m[1]);
}
