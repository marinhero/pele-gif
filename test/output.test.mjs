import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process'; import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { encodeGif, extract, scene } from '../scripts/core.mjs';
import { difference, readGif } from './gif.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), at = (...p) => path.join(root, ...p), read = (...p) => fs.readFileSync(at(...p), 'utf8');
let dir; before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pele-gif-test-')); }); after(() => fs.rmSync(dir, { recursive: true, force: true }));
const run = (args, input, env) => { const r = spawnSync(process.execPath, [at('scripts/render.mjs'), ...args], { input, encoding: 'utf8', cwd: dir, env: { ...process.env, ...env } }); return { ...r, all: r.stdout + r.stderr }; };
const put = (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };
const out = name => path.join(dir, name), list = d => fs.readdirSync(out(d)).sort();

// The built-in font under another name, with one more character that looks like its first real letter.
function fontWith(char) {
  const b = Buffer.from(fs.readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf'))), cmap = Buffer.alloc(40);
  cmap.writeUInt16BE(1, 2); cmap.writeUInt16BE(3, 4); cmap.writeUInt16BE(10, 6); cmap.writeUInt32BE(12, 8); // one table, for Unicode
  cmap.writeUInt16BE(12, 12); cmap.writeUInt32BE(28, 16); cmap.writeUInt32BE(1, 24); cmap.writeUInt32BE(char, 28); cmap.writeUInt32BE(char, 32); cmap.writeUInt32BE(40, 36);
  for (let i = 0; i < b.readUInt16BE(4); i++) if (b.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') { b.writeUInt32BE(b.length, 20 + i * 16); b.writeUInt32BE(cmap.length, 24 + i * 16); }
  return Buffer.concat([b, cmap]);
}

describe('GIF', () => {
  let s, g, gif;
  before(async () => { s = scene('sequenceDiagram\nA->>B: hi\n%% set x = 1\n%% why Because.\nB-->>A: yo'); g = await encodeGif(s); gif = readGif(Buffer.from(g.bytes)); });
  test('is complete, has the right size and plays once', () => { assert.deepEqual([gif.w, gif.h, gif.loop, gif.trailing], [s.w, s.h, null, 0]); assert.equal(gif.frames.length, g.n); });
  test('starts and ends on the finished diagram', () => { const done = s.draw(s.steps.length, 1).pixels; for (const f of [gif.frames[0], gif.frames.at(-1)]) assert.ok(difference(f.pixels, done, 3, 4) < .001); });
  test('every step ends on the frame it should', () => { const per = (g.n - 2) / 2; for (const i of [0, 1]) assert.ok(difference(gif.frames[(i + 1) * per].pixels, s.draw(i, 1).pixels, 3, 4) < .001, `step ${i}`); });
  test('the background is pure white', () => assert.deepEqual([...gif.frames[0].pixels.subarray(0, 3)], [255, 255, 255]));
  test('something moves in every frame of a step, and only changes are stored', () => { for (const f of gif.frames.slice(1, -1)) { assert.ok(f.painted > 0); assert.ok(f.painted < s.w * s.h * .4); } });
  test('frames stay on screen until the next one', () => assert.ok(gif.frames.every(f => f.dispose < 2)));
  test('delays add up, and pause at the end', () => { const ms = gif.frames.reduce((a, f) => a + f.delay, 0); assert.ok(Math.abs(ms - g.total * 1000) < 60); assert.equal(gif.frames.at(-1).delay, 2000); assert.ok(gif.frames.every(f => f.delay >= 20)); });
  test('speed and takes change the length', async () => {
    const t = async (code, v) => (await encodeGif(scene(code), v)).total, code = 'sequenceDiagram\nA->>B: hi\n', base = await t(code);
    assert.ok(await t(code, 2) < base); assert.ok(await t(`${code}%% takes 3\n`) > base);
  });
  for (const [plays, stored] of [[0, 0], [1, null], [2, 1], [5, 4]]) test(`plays ${plays || 'for ever'} is stored correctly`, async () => { const q = scene('flowchart LR\nA-->B'), r = readGif(Buffer.from((await encodeGif(q, 1, { plays })).bytes)); assert.equal(r.loop, stored); assert.ok(difference(r.frames.at(-1).pixels, q.draw(q.steps.length, 1).pixels, 3, 4) < .001); });
  test('pause sets the last delay and nothing else', async () => { const q = scene('flowchart LR\nA-->B'), d = async pause => readGif(Buffer.from((await encodeGif(q, 1, { pause })).bytes)).frames.map(f => f.delay), a = await d(2), b = await d(30); assert.equal(b.at(-1), 30000); assert.deepEqual(a.slice(0, -1), b.slice(0, -1)); });
  test('a final note gives readers longer by default', async () => { const last = async (c, opt) => readGif(Buffer.from((await encodeGif(scene(c), 1, opt)).bytes)).frames.at(-1).delay, c = 'flowchart LR\nA-->B\n'; assert.equal(await last(c), 2000); assert.equal(await last(c + '%% final Done'), 4000); assert.equal(await last(c + '%% final Done', { pause: 1 }), 1000); });
  test('speed changes a wipe too, and it still ends on the finished diagram', async () => {
    const q = scene('pie\n"a" : 1\n"b" : 2'), [slow, normal, fast] = [await encodeGif(q, .5), await encodeGif(q), await encodeGif(q, 4)]; assert.ok(slow.total > normal.total && normal.total > fast.total);
    for (const g of [slow, fast]) { const r = readGif(Buffer.from(g.bytes)), done = q.draw(q.steps.length, 1).pixels; assert.ok(difference(r.frames.at(-2).pixels, done, 3, 4) < .001); }
  });
  test('colours stay close when there are more of them than a GIF can hold', async () => { const q = scene('sequenceDiagram\nA->>B: hi\nB->>C: yo\nC->>D: x\nD->>E: y\nE->>F: z'), r = readGif(Buffer.from((await encodeGif(q, 4)).bytes)); assert.ok(difference(r.frames[0].pixels, q.draw(q.steps.length, 1).pixels, 3, 4, 8) < .0003); });
  test('a higher speed uses fewer frames for movement', async () => { const s = scene('sequenceDiagram\nA->>B: hi'); assert.ok((await encodeGif(s, 2)).n < (await encodeGif(s, 1)).n); });
  test('the same source always gives the same file', async () => { const code = 'flowchart LR\nA-->B', [a, b] = [await encodeGif(scene(code)), await encodeGif(scene(code))]; assert.ok(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))); });
});

describe('command line', () => {
  test('writes a GIF and a PNG, and reports on them', () => { const r = run([put('a.mmd', 'flowchart LR\nA-->B'), '-o', 'one']); assert.equal(r.status, 0, r.all); assert.deepEqual(list('one'), ['a.gif', 'a.png']); assert.match(r.stdout, /flowchart.*1248x\d+, \d+ frames, .*MB, smallest text [\d.]+pt/); assert.equal(fs.readFileSync(out('one/a.png')).toString('latin1', 1, 4), 'PNG'); });
  test('--plays and --pause reach the file', () => { const r = run([put('p.mmd', 'flowchart LR\nA-->B'), '-o', 'plays', '--plays', '0', '--pause', '7']); assert.match(r.stdout, /loops/); assert.ok(!/WARN/.test(r.stdout)); const g = readGif(fs.readFileSync(out('plays/p.gif'))); assert.equal(g.loop, 0); assert.equal(g.frames.at(-1).delay, 7000); });
  test('plays once by default, and says when --pause is pointless', () => { const f = put('q.mmd', 'flowchart LR\nA-->B'), r = run([f, '-o', 'once']); assert.match(r.stdout, /plays once/); assert.equal(readGif(fs.readFileSync(out('once/q.gif'))).loop, null); assert.match(run([f, '-o', 'once', '--pause', '9']).stdout, /--pause has no effect/); });
  test('--still writes only the PNG', () => { run([put('b.mmd', 'flowchart LR\nA-->B'), '-o', 'two', '--still']); assert.deepEqual(list('two'), ['b.png']); });
  test('reads stdin', () => { assert.equal(run(['-', '--still', '-o', 'three'], 'flowchart LR\nA-->B').status, 0); assert.deepEqual(list('three'), ['diagram.png']); });
  test('Markdown gives one file per diagram, and equal names do not collide', () => { fs.mkdirSync(out('sub'), { recursive: true }); const md = '```mermaid\nflowchart LR\nA-->B\n```\n```mermaid\npie\n"a" : 1\n```\n'; run([put('d.md', md), put('sub/d.md', md), '--still', '-o', 'four']); assert.deepEqual(list('four'), ['d-1-2.png', 'd-1.png', 'd-2-2.png', 'd-2.png']); });
  test('--page, --title and the panel options change the image', () => {
    const f = put('e.mmd', 'sequenceDiagram\nA->>B: hi\n%% set x = 1'), size = (...a) => run([f, '--still', '-o', 'five', ...a]).stdout.match(/(\d+)x(\d+)/).slice(1).map(Number), [w, h] = size();
    assert.equal(size('--page', 'landscape')[0], 1728); assert.equal(w, 1248); assert.ok(size('--title', 'T')[1] > h); assert.ok(size('--no-panel')[1] < h); assert.equal(size('--panel')[1], h);
  });
  test('one bad diagram does not stop the others', () => { const r = run([put('bad.mmd', 'flowchart LR\n A --> \n'), 'missing.mmd', put('ok.mmd', 'flowchart LR\nA-->B'), '--still', '-o', 'six']); assert.equal(r.status, 1); assert.match(r.stderr, /bad: .*line 2/i); assert.match(r.stderr, /missing\.mmd: file not found/); assert.ok(!/at .*\.mjs:\d+/.test(r.stderr)); assert.deepEqual(list('six'), ['ok.png']); });
  test('a missing file alone is an error, and creates no folder', () => { const r = run(['missing.mmd', '-o', 'none']); assert.equal(r.status, 1); assert.ok(!fs.existsSync(out('none'))); });
  test('Markdown without diagrams is an error', () => { const r = run([put('none.md', '# hi')]); assert.equal(r.status, 1); assert.match(r.stderr, /no mermaid blocks/); });
  for (const args of [[], ['x.mmd', '--page', 'a4'], ['x.mmd', '--page', 'constructor'], ['x.mmd', '--speed', '0'], ['x.mmd', '--speed', 'fast'], ['x.mmd', '--speed', '0.001'], ['x.mmd', '--speed', '21'], ['x.mmd', '--plays', '1.5'], ['x.mmd', '--plays=-1'], ['x.mmd', '--plays', ''], ['x.mmd', '--pause', '0'], ['x.mmd', '--pause', '9999'], ['x.mmd', '--nope'], ['x.mmd', '--panel', '--no-panel']]) test(`rejects: ${args.join(' ') || 'no arguments'}`, () => { const r = run(args); assert.equal(r.status, 2, r.all); assert.ok(!/at .*:\d+:\d+/.test(r.stderr)); });
  for (const o of ['file', 'file/sub']) test(`-o ${o} is a clear error when a file is in the way`, () => { put('file', ''); const r = run([put('o.mmd', 'flowchart LR\nA-->B'), '--still', '-o', o]); assert.equal(r.status, 1); assert.match(r.stderr, /cannot create this folder/); assert.ok(!/at .*:\d+:\d+/.test(r.stderr)); });
  test('a file with only an extension still writes inside the output folder', () => { run([put('.mmd', 'flowchart LR\nA-->B'), '--still', '-o', 'dot']); assert.deepEqual(list('dot'), ['diagram.png']); assert.ok(!fs.existsSync(out('dot.png'))); });
  test('names that differ only in capitals get separate files, as macOS and Windows need', () => { for (const d of ['c1', 'c2']) fs.mkdirSync(out(d), { recursive: true }); run([put('c1/x.mmd', 'flowchart LR\nA-->B'), put('c2/X.mmd', 'flowchart LR\nA-->B'), '--still', '-o', 'case']); assert.deepEqual(list('case').map(f => f.toLowerCase()), ['x-2.png', 'x.png']); });
  test('warns about a long GIF', () => assert.match(run(['-', '-o', 'long', '--speed', '0.1'], `sequenceDiagram\n${'A->>B: x\n%% why y\n%% takes 0.3\n'.repeat(4)}`).stdout, /WARN: long loop/));
  test('finds a system font by the characters it has', () => {
    const code = 'flowchart LR\nA[x \u0378]-->B', home = out('home'), env = { HOME: home, USERPROFILE: home }; fs.mkdirSync(path.join(home, '.fonts'), { recursive: true });
    assert.match(run(['-', '--still', '-o', 'nofont'], code, env).stdout, /come out as boxes: \u0378/);
    fs.writeFileSync(path.join(home, '.fonts', 'NotoSansTest-Regular.ttf'), fontWith(0x378)); fs.writeFileSync(path.join(home, '.fonts', 'NotoSansBroken-Regular.ttf'), 'not a font');
    const r = run(['-', '--still', '-o', 'font'], code, env); assert.equal(r.status, 0, r.all); assert.ok(!/WARN/.test(r.stdout), r.stdout);
    assert.ok(!fs.readFileSync(out('font/diagram.png')).equals(fs.readFileSync(out('nofont/diagram.png'))));
  });
  test('--help works', () => { const r = run(['--help']); assert.equal(r.status, 0); assert.match(r.stdout, /--no-panel/); });
  test('warns when text gets too small', () => assert.match(run(['-', '--still', '-o', 'seven'], `flowchart LR\n${Array.from({ length: 30 }, (_, i) => `N${i}[Box number ${i}]-->N${i + 1}`).join('\n')}`).stdout, /hard to read/));
  test('memory stays bounded on a long diagram', () => {
    const code = `sequenceDiagram\n${'A->>B: ping\nB-->>A: pong\n'.repeat(6)}`, js = `import{scene,encodeGif}from${JSON.stringify(new URL('../scripts/core.mjs', import.meta.url).href)};const g=await encodeGif(scene(${JSON.stringify(code)}));console.log(g.n,Math.round(process.resourceUsage().maxRSS/1024))`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', js], { encoding: 'utf8' }), [n, mb] = r.stdout.trim().split(' ').map(Number); assert.ok(n > 100, r.stderr); assert.ok(mb < 800, `peak was ${mb} MB for ${n} frames`);
  });
});

describe('project files', () => {
  const pkg = JSON.parse(read('package.json')), skill = read('SKILL.md'), front = skill.match(/^---\n([\s\S]*?)\n---\n/)[1], field = k => front.match(new RegExp(`^${k}: (.*)$`, 'm'))?.[1];
  test('SKILL.md follows the Agent Skills rules', () => { assert.match(field('name'), /^[a-z0-9]+(-[a-z0-9]+)*$/); assert.ok(field('name').length <= 64); assert.ok(field('description').length > 0 && field('description').length <= 1024); assert.equal(field('license'), pkg.license); });
  test('Pi and Codex files point at real things', () => { for (const f of [...pkg.pi.skills, ...Object.values(pkg.bin)]) assert.ok(fs.existsSync(at(f)), f); assert.ok(read('agents/openai.yaml').includes(`$${field('name')}`)); });
  test('every option is documented', () => { const opts = run(['--help']).stdout.match(/--[a-z-]+/g); for (const f of ['README.md', 'SKILL.md']) for (const x of opts) assert.ok(read(f).includes(x), `${x} in ${f}`); });
  test('README links and images exist', () => { for (const [, a, b] of read('README.md').matchAll(/\]\(((?!https?:|#)[^)]+)\)|src="([^"]+)"/g)) assert.ok(fs.existsSync(at(a || b)), a || b); });
  const mixed = extract(read('examples/mixed.md'), 'mixed.md');
  for (const [name, code] of [['sequence', read('examples/sequence.mmd')], ['flowchart', read('examples/flowchart.mmd')], ['state', read('examples/state.mmd')], ['mixed-1', mixed[0]]])
    test(`docs/${name}.gif matches its example`, () => { const s = scene(code), gif = readGif(fs.readFileSync(at(`docs/${name}.gif`))); assert.deepEqual([gif.w, gif.h], [s.w, s.h]); assert.ok(difference(gif.frames[0].pixels, s.draw(s.steps.length, 1).pixels, 3, 4) < .002, 'regenerate the images in docs/'); });
});
