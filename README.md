# pele-gif

Converts Mermaid diagrams to animated GIFs sized for Google Docs.

Diagrams are drawn step by step on a white background, scaled to the page width. It runs as a skill in [Codex](https://developers.openai.com/codex), [Pi](https://pi.dev), [Claude Code](https://claude.com/claude-code) and other agents that support [Agent Skills](https://agentskills.io), or from the command line.

<p align="center"><img src="docs/sequence.gif" width="560" alt="Animated sequence diagram of a coffee order moving between a customer, an app, payments and a barista"></p>

## Install

Requires [Node.js](https://nodejs.org/en/download) 20 or newer. Tested on Linux (Debian, Ubuntu, Fedora and Alpine), macOS and Windows.

### Codex and Pi

```bash
git clone https://github.com/marinhero/pele-gif.git ~/.agents/skills/mermaid-gif
npm install --prefix ~/.agents/skills/mermaid-gif
```

For Pi only, you can install it as a package instead:

```bash
pi install git:github.com/marinhero/pele-gif
```

Don't do both, or Pi will find the skill twice.

### Claude Code

Run the two commands above, then:

```bash
mkdir -p ~/.claude/skills
ln -s ~/.agents/skills/mermaid-gif ~/.claude/skills/mermaid-gif
```

### Other agents

Clone the repo into the agent's skills folder as `mermaid-gif` and run `npm install` there. If the agent doesn't support skills, tell it to follow `SKILL.md`.

## Usage

Ask the agent for a GIF:

> Make a GIF of our login flow for my Google Doc.

> Animate the diagrams in docs/architecture.md.

To call the skill by name, use `$mermaid-gif` in Codex, `/skill:mermaid-gif` in Pi, or `/mermaid-gif` in Claude Code.

From the command line:

```bash
cd ~/.agents/skills/mermaid-gif
node scripts/render.mjs examples/sequence.mmd -o ~/Downloads
```

This writes `sequence.gif` and `sequence.png`, a still of the finished diagram.

Input can be `.mmd` files, Markdown files, or `-` for standard input. Each Mermaid block in a Markdown file becomes a separate GIF, including blocks in lists and quotes. Blocks shown as an example inside another code block are skipped.

In Google Docs, use **Insert > Image > Upload from computer**.

### Options

| Option | Description |
|---|---|
| `-o DIR` | Output folder. Defaults to the current one. Existing files are overwritten. |
| `--page landscape` | Size for a landscape page. Default: `portrait`. |
| `--title "..."` | Add a heading to the image. |
| `--speed 1.5` | Playback speed, from `0.1` to `20`. Default: `1`. |
| `--plays N` | Play N times, then stop on the finished diagram. Default: `1`. Use `0` to loop forever. |
| `--pause SECONDS` | How long to hold the finished diagram before the next loop, when N isn't 1. Default: `2`, or `4` with a `%% final` note. |
| `--panel` | Always show the [panel](#panel). |
| `--no-panel` | Never show the panel. |
| `--still` | Write only the PNG. |

## Examples

| Flowchart | State diagram |
|---|---|
| <img src="docs/flowchart.gif" width="400" alt="Animated pull request flowchart"> | <img src="docs/state.gif" width="400" alt="Animated job state diagram"> |
| [`flowchart.mmd`](examples/flowchart.mmd) | [`state.mmd`](examples/state.mmd) |

Sequence diagram with `alt`, `loop`, activations and a note, from [`mixed.md`](examples/mixed.md):

<p align="center"><img src="docs/mixed-1.gif" width="480" alt="Animated sequence diagram with alt and loop blocks"></p>

## Panel

An optional panel below the diagram shows the current step, the reason for it, and a table of state values.

- By default, it appears only when the diagram contains `%%` notes like the ones below.
- `--panel` shows it for any diagram that has steps. Without notes, it lists only the current step.
- `--no-panel` hides it, which leaves more room for large diagrams.

Notes are written as Mermaid comments, which other renderers ignore. Each one applies to the message or note above it.

```
App->>Pay: Charge card
%% takes 1.4
Pay-->>App: Approved
%% set order = paid
%% why Only a paid order reaches the barista.
```

| Comment | Description |
|---|---|
| `%% why TEXT` | Show a reason during this step. |
| `%% set NAME = VALUE` | Set a state value. All values are listed from the start, with `-` until they are set. |
| `%% takes N` | Multiply the step's duration by N. |

`why`, `set` and `takes` work in sequence diagrams only. The script warns if they appear in other types, or if there are more state values than fit on the page.

### Final state

The finished diagram normally repeats the last step in the panel. Use `%% final` to show something else. `why` and `set` lines after it apply to the finished diagram, not to the last message.

```
%% final Order complete
%% why Paid, made and handed over.
%% set order = collected
```

This works in every diagram type that has steps, including flowcharts.

## Notes

- Sequence, flowchart, state, ER and class diagrams animate step by step. Other types, such as pie charts, are revealed with a wipe.
- Arrows animate in the order they appear in the source.
- In Google Docs and Chrome, a GIF starts playing when it first scrolls into view.
- The first frame is the finished diagram, for exports that keep only one frame.
- The script warns when text would be smaller than 7.5pt on the page or when the GIF is longer than 40 seconds.
- The script reports an error if the image is over the [limits Google documents](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request) for Docs: 50 MB and 25 megapixels.
- Rendering is local. Nothing is uploaded.

## Limitations

- Layout differs from Mermaid's own renderer. Mermaid themes and HTML labels are not supported.
- Emoji are not supported. They come out blank or as a box.
- Text uses Arimo, which has the same widths as Arial. Characters it lacks, such as Chinese or Arabic, need a system font. On minimal Linux installs, add the matching Noto fonts. The script names any characters that no font can draw.
- On Linux, labels that mix Arabic with another script may show boxes.

## Development

```bash
npm install
npm test
```

The tests use Node's built-in runner. If a change alters the output on purpose, regenerate the images in `docs/`, which the tests compare against the examples.

## Credits

Diagrams are rendered with [Pele](https://pele.run). This project is not affiliated with Pele or Obsidian.

## License

[MIT](LICENSE)
