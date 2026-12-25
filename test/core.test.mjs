import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PAGES, extract, flatten, readFinal, readNotes, scene } from '../scripts/core.mjs';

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
  test('limits takes and ignores bad values', () => assert.deepEqual(['0', '99', 'abc', '0.5'].map(v => readNotes(`A->>B: x\n%% takes ${v}`)[0].takes), [1, 10, 1, 0.5]));
  test('ignores a set without a value and notes before any message', () => assert.deepEqual(readNotes('%% why early\nA->>B: x\n%% set nothing').map(n => [n.why, n.set]), [[undefined, []]]));
});

describe('flatten', () => {
  test('leaves no CSS variables behind', () => assert.equal(flatten('<svg style="--_a:var(--pele-bg,#000);--_b:var(--_a)"><rect fill="var(--_b)" stroke="var(--nope,var(--other,#123456))" style="rx:var(--pele-radius)"/></svg>').includes('var('), false));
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
  test('a heading is optional, and --no-panel still wins', () => { assert.equal(readFinal('A->>B: x\n%% final').title, 'Final state'); assert.equal(scene(FINAL, { panel: false }).panel, false); });
  test('messages after it get their own notes again', () => assert.deepEqual(readNotes('A->>B: x\n%% final Done\n%% why f\nB->>A: y\n%% why g').map(n => n.why), [undefined, 'g']));
  test('says so when there are no steps', () => assert.match(scene('pie\n"a" : 1\n%% final Done').warn.join(), /no panel/));
});

describe('page fit', () => {
  const big = `sequenceDiagram\n${Array.from({ length: 40 }, (_, i) => `P${i % 7}->>P${(i + 1) % 7}: message number ${i}`).join('\n')}`;
  for (const [name, page] of Object.entries(PAGES)) for (const [kind, code] of [['small', 'flowchart LR\nA-->B'], ['huge', big], ['wide', `flowchart LR\n${Array.from({ length: 20 }, (_, i) => `N${i}-->N${i + 1}`).join('\n')}`]])
    test(`${kind} diagram on a ${name} page`, () => { const s = scene(code, { page, title: 'A title', panel: true }); assert.equal(s.w, page.w * 2); assert.ok(s.h <= page.h * 2 + 2, `${s.h}`); assert.ok(s.w * s.h < 25e6); });
  test('small diagrams are not blown up', () => assert.ok(scene('flowchart LR\nA-->B').minPt <= 16 * 1.2 * .75 + .01));
  test('the title is drawn and escaped', () => assert.ok(words(scene('flowchart LR\nA-->B', { title: 'Q&A <1>' }).svg(0, 1)).includes('Q&A <1>')));
});

describe('characters', () => {
  test('warns about emoji', () => assert.match(scene('flowchart LR\nA[Ship 🎉]-->B').warn.join(), /emoji/));
  test('accents, Greek and Cyrillic need no extra font', () => assert.deepEqual(scene('flowchart LR\nA[Café Ελλάδα Привет]-->B').warn, []));
  test('other scripts draw or warn, without failing', () => assert.doesNotThrow(() => scene('sequenceDiagram\nA->>B: 你好').draw(0, 1)));
});

test('syntax errors name the line', () => assert.throws(() => scene('flowchart LR\n A --> \n'), /line 2/i));
