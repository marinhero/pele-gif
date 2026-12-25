import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { render as pele } from 'pele';
import { PAGES, extract, flatten, readFinal, readNotes, scene, tooBig, uncovered } from '../scripts/core.mjs';

const NOTES = `sequenceDiagram
participant A as App
participant D as Database
A->>D: save
%% set row = pending
%% why The write has started.
%% takes 2
D-->>A: ok
%% set row = saved
%% set app sees = done
`;
const words = svg => [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)));
const titles = s => s.steps.map(x => x.title);

describe('extract', () => {
  test('a plain file is one diagram', () => assert.deepEqual(extract('flowchart TB\nA-->B', 'x.mmd'), ['flowchart TB\nA-->B']));
  test('takes every mermaid block from Markdown and skips other code', () => assert.deepEqual(extract('# T\n```mermaid\npie\n```\n```js\nno\n```\n  ```mermaid\n  graph LR\n  ```\n', 'x.md'), ['pie\n', '  graph LR\n']));
  test('Markdown without diagrams gives none', () => assert.deepEqual(extract('hello', 'x.md'), []));
  test('fenced text from stdin is treated as Markdown', () => assert.deepEqual(extract('```mermaid\npie\n```', '-'), ['pie\n']));
  test('handles Windows line endings and a byte order mark', () => assert.deepEqual(extract('\uFEFF```mermaid\r\npie\r\n```\r\n', 'x.md'), ['pie\n']));
  for (const [name, md, want] of [
    ['tildes', '~~~mermaid\npie\n~~~', ['pie\n']],
    ['longer fences, which hold shorter ones', '````mermaid\npie\n```\n````', ['pie\n```\n']],
    ['a space, capitals and options after the fence', '``` Mermaid {width=50%}\npie\n```', ['pie\n']],
    ['a list item', '- ```mermaid\n  pie\n  ```\n1. ```mermaid\n   gantt\n   ```', ['  pie\n', '   gantt\n']],
    ['a quote', '> ```mermaid\n> pie\n>   "a" : 1\n> ```\n>> ~~~mermaid\n>> gantt\n>> ~~~', ['pie\n  "a" : 1\n', 'gantt\n']],
    ['a quote that ends before its fence', '> ```mermaid\n> pie\ntext\n```mermaid\ngantt\n```', ['pie\n', 'gantt\n']],
    ['a block that is never closed', '```mermaid\npie', ['pie\n']],
    ['a fence closed only by its own kind', '```mermaid\npie\n~~~\n```', ['pie\n~~~\n']],
  ]) test(`Markdown: ${name}`, () => { assert.deepEqual(extract(md, 'x.md'), want); assert.deepEqual(extract(md, '-'), want); });
  test('skips examples inside other code, and languages that only start with mermaid', () => { assert.deepEqual(extract('````md\n```mermaid\npie\n```\n````\n~~~\n```mermaid\npie\n```\n~~~', 'x.md'), []); assert.deepEqual(extract('```mermaid-config\nx\n```\n```mermaidjs\nx\n```', 'x.md'), []); });
});

describe('readNotes', () => {
  test('attaches notes to the message above', () => {
    const [a, b] = readNotes(NOTES);
    assert.equal(a.why, 'The write has started.'); assert.equal(a.takes, 2); assert.deepEqual(a.set, [['row', 'pending']]);
    assert.deepEqual(b.set, [['row', 'saved'], ['app sees', 'done']]);
  });
  test('counts every kind of arrow, and notes, but not other lines', () => {
    const arrows = ['->', '-->', '->>', '-->>', '-x', '--x', '-)', '--)', '<<->>', '<<-->>'];
    assert.equal(readNotes(['sequenceDiagram', 'participant A as x: y', 'loop every: day', ...arrows.map(a => `A${a}B: hi`), 'A->>+B: on', 'B-->>-A: off', 'Note over A,B: n', 'note right of A: n', 'end', '%% A->>B: comment'].join('\n')).length, arrows.length + 4);
  });
  test('limits takes and ignores bad values', () => assert.deepEqual(['0', '99', 'abc', '0.5', '0.1', '-5'].map(v => readNotes(`A->>B: x\n%% takes ${v}`)[0].takes), [1, 10, 1, 0.5, 0.3, 0.3]));
  test('ignores a set without a value and notes before any message', () => assert.deepEqual(readNotes('%% why early\nA->>B: x\n%% set nothing').map(n => [n.why, n.set]), [[undefined, []]]));

  // Compared with what Pele really draws, because one line counted wrongly would drop or shift every note.
  const lineUp = (code, at, name = JSON.stringify(code)) => test(`lines up: ${name}`, () => { const s = scene(`sequenceDiagram\n${code}`); assert.deepEqual(s.warn, []); assert.deepEqual(s.steps.map(q => q.why), Array.from({ length: s.steps.length }, (_, i) => (i === at ? 'W' : undefined))); });
  for (const a of ['->', '-->', '->>', '-->>', '-x', '--x', '-)', '--)', '<<->>', '<<-->>', '-|\\', '--|\\', '-|/', '--|/', '/|-', '/|--', '\\|-', '\\|--', '-\\\\', '--\\\\', '-//', '--//', '//-', '//--', '\\\\-', '\\\\--', '()->>', '->>()'])
    lineUp(`A->>B: first\nA${a}B: hi\n%% why W\nB->>A: last`, 1, `arrow ${a}`);
  for (const [code, at] of [
    ['A->>B: a; B->>A: b\n%% why W', 1], ['A->>B: a;\n%% why W', 0], ['A->>B: a #35; b\n%% why W', 0], ['Note over A: x; A->>B: y\n%% why W', 1],
    ['participant A as X->Y: z\nactor B as q-->r: s\nA->>B: hi\n%% why W', 0], ['title a->b: c\nA->>B: hi\n%% why W', 0], ['accTitle: a->b: c\naccDescr {\na->b: c\n}\nA->>B: hi\n%% why W', 0],
    ['alt a->b: c\nA->>B: x\n%% why W\nelse c->d: e\nB->>A: y\nend', 0], ['loop a->b: c\nA->>B: x\nend\nB->>A: y\n%% why W', 1], ['par a->b: c\nA->>B: x\nand c->d: e\nB->>A: y\n%% why W\nend', 1],
    ['critical a->b: c\nA->>B: x\noption c->d: e\nB->>A: y\n%% why W\nend', 1], ['break a->b: c\nA->>B: x\n%% why W\nend', 0], ['title->>B: hi\n%% why W', 0], ['link ->>B: hi\n%% why W', 0],
    ['A->>B: hi\ncreate participant C\nB->>C: make\n%% why W\ndestroy C\nB-xC: bye', 1], ['Note over A: only a note\n%% why W', 0],
  ]) lineUp(code, at);
  test('front matter is not mistaken for a message', () => assert.equal(readNotes('---\nfoo a->>b: c\n---\nsequenceDiagram\nA->>B: x').length, 1));
  test('when they cannot be lined up, says so and leaves them out', () => { const s = scene('%%{init: {"x":\n"a->>b", "y": 1}}%%\nsequenceDiagram\nA->>B: hi\n%% why W'); assert.match(s.warn.join(), /could not line up/); assert.equal(s.steps[0].why, undefined); });
  test('says so in diagrams where they have no effect, but not for the ones after %% final', () => {
    for (const c of ['flowchart LR\nA-->B', 'pie\n"a" : 1']) for (const n of ['why x', 'set a = 1', 'takes 2']) assert.match(scene(`${c}\n%% ${n}`).warn.join(), /sequence diagrams only/);
    assert.deepEqual(scene('flowchart LR\nA-->B\n%% final Done\n%% why x\n%% set a = 1').warn, []);
  });
});

describe('flatten', () => {
  test('leaves no CSS variables behind', () => assert.equal(flatten('<svg style="--_a:var(--pele-bg,#000);--_b:var(--_a)"><rect fill="var(--_b)" stroke="var(--nope,var(--other,#123456))" style="rx:var(--pele-radius)"/></svg>').includes('var('), false));
  test('leaves the text of a label alone', () => { const s = scene('sequenceDiagram\nA->>B: use var(--pele-bg) now'); assert.deepEqual(titles(s), ['A to B: use var(--pele-bg) now']); assert.ok(words(s.svg(1, 1)).includes('use var(--pele-bg) now')); });
  test('uses the theme over defaults, and defaults when there is none', () => { const s = flatten('<svg style=""><rect fill="var(--pele-bg,#000)" stroke="var(--nope,#123)"/></svg>'); assert.match(s, /fill="#ffffff"/); assert.match(s, /stroke="#123"/); });
});

describe('order and step names', () => {
  test('sequence messages and notes follow the source', () => assert.deepEqual(titles(scene('sequenceDiagram\nparticipant A as App\nparticipant B as Bee\nA->>B: one\nNote over A,B: two\nB->>B: three\nB-->>A: four')), ['App to Bee: one', 'Note: two', 'Bee: three', 'Bee to App: four']));
  test('blocks and activations keep the order', () => assert.deepEqual(titles(scene('sequenceDiagram\nautonumber\nA->>+B: 1st\nalt yes\nB->>C: 2nd\nloop again\nC-->>C: 3rd\nend\nelse no\nB-->>-A: 4th\nend')), ['A to B: 1st', 'B to C: 2nd', 'C: 3rd', 'B to A: 4th']));
  test('wrapped messages keep their full text', () => { const long = 'a very long message that will certainly need to wrap somewhere'; const s = scene(`sequenceDiagram\nA->>B: ${long}\nB->>C: ${long}\nC->>D: ${long}`); assert.deepEqual(titles(s), [`A to B: ${long}`, `B to C: ${long}`, `C to D: ${long}`]); });
  test('flowchart arrows follow the source, with each box shown once', () => {
    const s = scene('flowchart TB\nA[Start] --> B{Ok?}\nB -->|no| C[Fix]\nC -.-> B\nB -->|yes| D[Done]');
    assert.deepEqual(titles(s), ['Start', 'Start to Ok?', 'Ok? to Fix: no', 'Fix to Ok?', 'Ok? to Done: yes']);
    const shown = s.steps.flatMap(x => [...x.els, ...(x.late || [])]); assert.equal(new Set(shown).size, shown.length);
  });
  test('unconnected boxes and subgraphs all appear', () => { const s = scene('flowchart TB\nA --> B\nsubgraph S [Group]\nB --> C\nend\nZ[Alone]'), last = s.svg(s.steps.length, 1); for (const w of ['A', 'B', 'C', 'Group', 'Alone']) assert.ok(words(last).includes(w), w); assert.ok(!/ opacity=/.test(last)); assert.equal(titles(s).at(-1), 'Alone'); });
  test('arrows to and from a group name the group, not a box inside it', () => {
    for (const d of ['TB', 'LR']) assert.deepEqual(titles(scene(`flowchart ${d}\nX --> S\nsubgraph S [Group]\nB --> C\nend\nS --> Y\nC --> Y`)), ['X', 'X to Group', 'B', 'B to C', 'Group to Y', 'C to Y'], d);
    assert.deepEqual(titles(scene('flowchart TB\nsubgraph S1\nA\nend\nsubgraph S2\nB\nend\nS1 --> S2')).slice(0, 2), ['S1', 'S1 to S2']);
    assert.deepEqual(titles(scene('flowchart TB\nsubgraph O\nsubgraph I\nA-->B\nend\nC-->I\nend\nX-->O\nX-->A')), ['A', 'A to B', 'C', 'C to I', 'X', 'X to O', 'X to A']);
    assert.deepEqual(titles(scene('stateDiagram-v2\n[*] --> Active\nstate Active {\n[*] --> Idle\nIdle --> Run\n}\nActive --> [*]')), ['Start', 'Start to Active', 'Start', 'Start to Idle', 'Idle to Run', 'Active to End']);
  });
  test('a group title that an arrow crosses appears with its group', () => { const s = scene('flowchart TB\nX --> S\nsubgraph S [Group]\nB --> C\nend'), faint = i => /<g(?=[^>]*opacity="0\.14")[^>]*class="pele-cluster-title"/.test(s.svg(i, 1)); assert.ok(faint(0)); assert.ok(!faint(1)); });
  test('state, class and ER diagrams name their steps', () => {
    assert.deepEqual(titles(scene('stateDiagram-v2\n[*] --> Idle\nIdle --> Busy: go\nBusy --> [*]')), ['Start', 'Start to Idle', 'Idle to Busy: go', 'Busy to End']);
    assert.ok(titles(scene('classDiagram\nAnimal <|-- Dog : is')).some(t => /Animal.*Dog.*is|Dog.*Animal.*is/.test(t)));
    assert.ok(titles(scene('erDiagram\nUSER ||--o{ ORDER : places')).some(t => /USER to ORDER: places|ORDER to USER: places/.test(t)));
  });
});

describe('animation', () => {
  const s = scene(NOTES, { panel: false });
  test('later steps are faint, finished ones are not', () => { const faint = q => (q.match(/opacity="0\.14"/g) || []).length; assert.ok(faint(s.svg(0, .5)) > 0); assert.ok(faint(s.svg(1, .5)) < faint(s.svg(0, .5))); assert.equal(/opacity=/.test(s.svg(2, 1)), false); });
  test('blocks, activations and notes appear with their first message', () => {
    const q = scene('sequenceDiagram\nA->>B: one\nalt x\nB->>+A: two\nA-->>-B: three\nend\nNote over A: four'), faint = (i, c) => new RegExp(`<\\w+(?=[^>]*opacity="0\\.14")[^>]*class="${c}`).test(q.svg(i, 1));
    for (const [c, i] of [['pele-frame', 1], ['pele-activation"', 1], ['pele-note"', 3]]) { assert.ok(faint(i - 1, c), `${c} is faint before step ${i}`); assert.ok(!faint(i, c), `${c} is shown in step ${i}`); }
  });
  test('the dot moves along the arrow and is gone at the end', () => { const x = p => +s.svg(0, p).match(/<circle[^>]*?cx="([\d.]+)"/)[1]; assert.ok(x(.2) < x(.5) && x(.5) < x(.8)); assert.ok(!s.svg(2, 1).includes('#1a73e8')); });
  test('frames depend only on their position, not on what was drawn before', () => { const once = s.svg(0, .5); s.svg(2, 1); s.svg(1, .3); assert.equal(s.svg(0, .5), once); });
  test('box highlights are undone', () => { const g = scene('flowchart TB\nA-->B-->C'), end = g.svg(g.steps.length, 1); for (let i = 0; i < g.steps.length; i++) g.svg(i, 1); assert.equal(g.svg(g.steps.length, 1), end); });
  test('a box appears once the dot reaches it', () => { const g = scene('flowchart TB\nA-->B'), faint = p => /<g(?=[^>]*opacity="0\.14")[^>]*data-id="B"/.test(g.svg(1, p)); assert.ok(faint(.5)); assert.ok(!faint(1)); });
  test('a wipe runs along the longer side', () => { const cover = c => scene(c).svg(5, 1).match(/<rect x="([^"]+)" y="([^"]+)"[^>]*fill="#ffffff"\/><\/g>/).slice(1).map(Number); const [, wide] = cover('pie\n"a" : 1\n"b" : 2'), [tall] = cover('flowchart TB\nA'.replace('A', 'A["a<br/>b<br/>c<br/>d<br/>e"]')); assert.equal(wide, -1); assert.equal(tall, -1); });
  test('pie labels are dark enough to read', () => { const t = scene('pie\n"a" : 1\n"b" : 2').svg(24, 1).match(/<text\b[^>]*>/g); assert.ok(t.length); assert.ok(t.every(x => x.includes('fill="#202124"'))); });
  test('types without arrows get a wipe', () => { const p = scene('pie\n"a" : 1\n"b" : 2'); assert.equal(p.mode, 'wipe'); assert.notEqual(p.svg(3, 1), p.svg(p.steps.length, 1)); });
});

describe('panel', () => {
  const at = (s, i, p = 1) => words(s.svg(i, p));
  test('appears by itself only when there are notes', () => { assert.equal(scene(NOTES).panel, true); assert.equal(scene('sequenceDiagram\nA->>B: hi').panel, false); assert.equal(scene('flowchart TB\nA-->B').panel, false); });
  test('can be forced on and off', () => { assert.equal(scene('flowchart TB\nA-->B', { panel: true }).panel, true); assert.equal(scene(NOTES, { panel: false }).panel, false); });
  test('off leaves no trace and makes the image shorter', () => { const off = scene(NOTES, { panel: false }); assert.ok(off.h < scene(NOTES).h); assert.ok(!at(off, 2).some(w => /pending|The write|app sees/.test(w))); });
  test('off gives a tall diagram larger text', () => { const tall = NOTES + 'A->>D: again\nD-->>A: ok\n'.repeat(12); assert.ok(scene(tall, { panel: false }).minPt > scene(tall).minPt); });
  test('shows the step and its reason', () => { const w = at(scene(NOTES), 0); assert.ok(w.includes('App to Database: save')); assert.ok(w.includes('The write has started.')); assert.ok(!at(scene(NOTES), 1).includes('The write has started.')); });
  test('lists every value from the start and updates them when a step ends', () => {
    const s = scene(NOTES), table = (i, p) => at(s, i, p).slice(-4);
    assert.deepEqual(s.states, ['row', 'app sees']);
    assert.deepEqual(table(0, .5), ['row', '-', 'app sees', '-']); assert.deepEqual(table(0, 1), ['row', 'pending', 'app sees', '-']);
    assert.deepEqual(table(1, .5), ['row', 'pending', 'app sees', '-']); assert.deepEqual(table(2, 1), ['row', 'saved', 'app sees', 'done']);
  });
  test('a value is highlighted only in the step that changes it', () => { const s = scene(NOTES), color = (i, p, v) => s.svg(i, p).match(new RegExp(`fill="(#\\w+)"[^>]*>${v}</text>`))[1]; assert.equal(color(0, 1, 'pending'), '#1a73e8'); assert.equal(color(1, .5, 'pending'), '#202124'); });
  test('long text is cut to fit, and markup in it is escaped', () => {
    const s = scene(`sequenceDiagram\nA->>B: x\n%% set ${'name '.repeat(20)} = ${'value '.repeat(20)}\n%% why ${'word '.repeat(200)}\nB->>A: y\n%% set tag = <b>&"x"\n`), svg = s.svg(0, 1);
    assert.ok(at(s, 0).filter(w => w.endsWith('…')).length >= 3); assert.ok(at(s, 2).includes('<b>&"x"')); assert.ok(!svg.includes('<b>')); assert.doesNotThrow(() => s.draw(2, 1));
  });
  for (const [name, page] of Object.entries(PAGES)) test(`a long state table leaves room for the diagram on a ${name} page`, () => {
    const code = n => `sequenceDiagram\nA->>B: hi\n${Array.from({ length: n }, (_, i) => `%% set key${i} = v${i}`).join('\n')}`, few = scene(code(10), { page }), many = scene(code(60), { page, title: 'T' });
    assert.deepEqual(few.warn, []); assert.equal(few.states.length, 10);
    assert.equal(many.minPt, few.minPt); assert.ok(many.h <= page.h * 2 + 2); assert.ok(many.states.length > 10 && many.states.length < 60);
    assert.match(many.warn.join(), new RegExp(`first ${many.states.length} of 60`)); assert.equal(many.warn.join().includes('--page portrait'), name === 'landscape'); assert.equal(at(many, 1).at(-1), `v${many.states.length - 1}`);
    const big = scene(code(60) + '\nB->>A: again'.repeat(30), { page }); assert.ok(big.minPt > 0); assert.ok(big.h <= page.h * 2 + 2);
  });
  test('without the panel, a long state table costs nothing', () => assert.deepEqual(scene(`sequenceDiagram\nA->>B: hi\n${'%% set k = 1\n'.replace('k', 'k1')}${Array.from({ length: 60 }, (_, i) => `%% set n${i} = 1`).join('\n')}`, { panel: false }).warn, []));
  test('says so when a diagram has no steps to list', () => { const s = scene('pie\n"a" : 1', { panel: true }); assert.equal(s.panel, false); assert.match(s.warn.join(), /no panel/); });
  test('notes inside blocks still line up', () => { const s = scene('sequenceDiagram\nA->>B: one\nalt x\nB->>C: two\n%% set k = 2\nelse y\nNote over A: three\n%% set k = 3\nend'); assert.deepEqual(s.warn, []); assert.deepEqual(s.steps.map(q => q.set), [[], [['k', '2']], [['k', '3']]]); });
});

describe('final state', () => {
  const at = (s, i, p = 1) => words(s.svg(i, p)), FINAL = NOTES + '%% final All done\n%% why Nothing left to do.\n%% set row = archived\n%% set extra = 1\n';
  test('has its own heading, reason and values', () => { const s = scene(FINAL), w = at(s, 2); for (const x of ['All done', 'Nothing left to do.', 'archived']) assert.ok(w.includes(x), x); assert.ok(!w.includes('Database to App: ok')); assert.deepEqual(w.slice(-6), ['row', 'archived', 'app sees', 'done', 'extra', '1']); });
  test('does not leak into the last step', () => { const s = scene(FINAL), w = at(s, 1); assert.ok(w.includes('Database to App: ok') && w.includes('saved')); assert.ok(!w.some(x => /All done|Nothing left|archived/.test(x))); assert.deepEqual(readNotes(FINAL), readNotes(NOTES)); });
  test('highlights only the values it changes', () => { const svg = scene(FINAL + '%% set app sees = done\n').svg(2, 1), color = v => svg.match(new RegExp(`fill="(#\\w+)"[^>]*>${v}</text>`))[1]; assert.equal(color('archived'), '#1a73e8'); assert.equal(color('done'), '#202124'); });
  test('without it the last step stays', () => { assert.equal(readFinal(NOTES), null); assert.ok(at(scene(NOTES), 2).includes('Database to App: ok')); });
  test('works in flowcharts and state diagrams, and turns the panel on', () => { for (const c of ['flowchart TB\nA-->B', 'stateDiagram-v2\n[*] --> A']) { const s = scene(`${c}\n%% final Shipped\n%% set version = 2`); assert.equal(s.panel, true); assert.ok(at(s, s.steps.length).includes('Shipped')); assert.ok(!at(s, s.steps.length - 1).includes('Shipped')); assert.deepEqual(at(s, 0).slice(-2), ['version', '-']); assert.equal(at(s, s.steps.length).at(-1), '2'); } });
  test('only a whole word counts', () => { for (const c of ['%% final-state is unknown', '%% finally done']) assert.equal(readFinal(`A->>B: x\n${c}`), null); });
  test('a heading is optional, and --no-panel still wins', () => { assert.equal(readFinal('A->>B: x\n%% final').title, 'Final state'); assert.equal(scene(FINAL, { panel: false }).panel, false); });
  test('messages after it get their own notes again', () => assert.deepEqual(readNotes('A->>B: x\n%% final Done\n%% why f\nB->>A: y\n%% why g').map(n => n.why), [undefined, 'g']));
  test('says so when there are no steps', () => assert.match(scene('pie\n"a" : 1\n%% final Done').warn.join(), /no panel/));
});

describe('page fit', () => {
  const big = `sequenceDiagram\n${Array.from({ length: 40 }, (_, i) => `P${i % 7}->>P${(i + 1) % 7}: message number ${i}`).join('\n')}`;
  for (const [name, page] of Object.entries(PAGES)) for (const [kind, code] of [['small', 'flowchart LR\nA-->B'], ['huge', big], ['wide', `flowchart LR\n${Array.from({ length: 20 }, (_, i) => `N${i}-->N${i + 1}`).join('\n')}`]])
    test(`${kind} diagram on a ${name} page`, () => { const s = scene(code, { page, title: 'A title', panel: true }); assert.equal(s.w, page.w * 2); assert.ok(s.h <= page.h * 2 + 2, `${s.h}`); assert.ok(s.w * s.h < 25e6); });
  const margin = s => { const { pixels: p } = s.draw(s.steps.length, 1); for (let y = 0; y < s.h; y++) for (let x = s.w - 20; x < s.w; x++) if (p[(y * s.w + x) * 4] !== 255) return false; return true; };
  for (const [name, t] of [['a URL', 'See https://example.com/' + 'averylongpart/'.repeat(12)], ['one long word', 'W'.repeat(500)], ['text without spaces', 'Ж'.repeat(150)], ['accents built from two characters', 'e\u0301'.repeat(200)]]) test(`${name} stays on the page, in the title and in the panel`, () => {
    const s = scene(`sequenceDiagram\nA->>B: x\n%% why ${t}\n%% set state = ${t}`, { title: t }), w = words(s.svg(1, 1)); assert.ok(margin(s)); assert.ok(w.filter(x => x.endsWith('…')).length >= 2); assert.ok(!w.some(x => x.startsWith('\u0301')));
  });
  test('a word that needs two lines keeps all its letters', () => { const t = 'https://example.com/' + 'part/'.repeat(12), w = words(scene('flowchart LR\nA-->B', { title: `See ${t}` }).svg(0, 1)); assert.equal(w[0] + w[1], `See ${t}`); });
  test('long messages wrap when that makes the text larger', () => { const t = 'a very long message that will certainly need to wrap somewhere', code = `sequenceDiagram\nA->>B: ${t}\nB->>C: ${t}\nC->>D: ${t}`, plain = pele(code, { fontFamily: 'Arimo', fontSize: 16 }); const small = Math.min(1.2, (PAGES.portrait.w - 28) / plain.width) * 14 * .75; assert.ok(scene(code).minPt > small * 1.03, `${scene(code).minPt} and ${small}`); });
  test('the limits of Google Docs', () => { assert.ok(tooBig(50e6, 10, 10)); assert.ok(tooBig(1, 5000, 5000)); assert.ok(!tooBig(49e6, 4999, 5000)); });
  test('small diagrams are not blown up', () => assert.ok(scene('flowchart LR\nA-->B').minPt <= 16 * 1.2 * .75 + .01));
  test('the title is drawn and escaped', () => assert.ok(words(scene('flowchart LR\nA-->B', { title: 'Q&A <1>' }).svg(0, 1)).includes('Q&A <1>')));
});

describe('characters', () => {
  test('warns about emoji', () => assert.match(scene('flowchart LR\nA[Ship 🎉]-->B').warn.join(), /emoji/));
  test('warns about flags too, but not about signs the font has, or emoji in a comment', () => { assert.match(scene('flowchart LR\nA["🇫🇷"]-->B').warn.join(), /emoji/); assert.deepEqual(scene('flowchart LR\n%% 🎉\nA["© 2024 Foo™ ↔ é"]-->B').warn, []); });
  test('knows which characters the built-in font has', () => { assert.deepEqual(uncovered('a é Ω Ж → ↔ ≤ ∞ © ™ …\u200d\n'), []); assert.deepEqual(uncovered('p ⇒ q ∀ x ∈ S ⇒ 你'), ['⇒', '∀', '∈', '你']); });
  test('names the characters that no font can draw, wherever they are shown', () => {
    const none = '\u0378'; // not assigned, so no font has it
    for (const s of [scene(`flowchart LR\nA[x${none}]-->B`), scene('flowchart LR\nA-->B', { title: none }), scene(`sequenceDiagram\nA->>B: x\n%% why ${none}`), scene(`sequenceDiagram\nA->>B: x\n%% set a = ${none}`)]) { assert.ok(s.warn.join().includes(`boxes: ${none}.`)); assert.doesNotThrow(() => s.draw(0, 1)); }
    assert.deepEqual(scene(`sequenceDiagram\nA->>B: x\n%% why ${none}`, { panel: false }).warn, []);
  });
  test('control characters are left out', () => { const s = scene('sequenceDiagram\nA->>B: x\n%% why re\u001bd', { title: 'a\u0001b' }); assert.ok(words(s.svg(1, 1)).includes('ab')); assert.ok(words(s.svg(1, 1)).includes('red')); assert.doesNotThrow(() => s.draw(1, 1)); });
  test('accents, Greek and Cyrillic need no extra font', () => assert.deepEqual(scene('flowchart LR\nA[Café Ελλάδα Привет]-->B').warn, []));
  test('other scripts draw or warn, without failing', () => assert.doesNotThrow(() => scene('sequenceDiagram\nA->>B: 你好').draw(0, 1)));
});

test('syntax errors name the line', () => assert.throws(() => scene('flowchart LR\n A --> \n'), /line 2/i));
