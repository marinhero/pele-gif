---
name: mermaid-gif
description: Turn Mermaid diagrams into clean animated GIFs sized for Google Docs, with a white background, Arial-style text, soft colours and labels readable at page width. Use this whenever the user wants a Mermaid diagram (sequence, flowchart, state, ER, class or other) as a GIF or animated image, wants to put or animate a diagram in a Google Doc, or asks for an animated architecture or event-flow diagram for a document, even if they don't say "Mermaid" and you have to write the diagram first. Also use it for a matching still PNG. Not for interactive pages or video.
license: MIT
compatibility: Needs Node.js 20 or newer. The first run needs network access for npm install.
---

# Mermaid to Google Docs GIF

`scripts/render.mjs` draws Mermaid source with [Pele](https://pele.run), then animates the result: a dot travels along each arrow and the diagram fills in step by step.

## Run it

Paths here are relative to the folder that holds this file. Below, `SKILL_DIR` stands for its absolute path.

```bash
node SKILL_DIR/scripts/render.mjs diagram.mmd -o .
```

If that reports `ERR_MODULE_NOT_FOUND`, the dependencies aren't installed yet. Run this once, then try again:

```bash
npm install --prefix SKILL_DIR
```

It needs Node 20 or newer and nothing else, on Linux, macOS or Windows. In a sandbox, the install needs network access and permission to write to `SKILL_DIR`, so ask for approval if it's blocked. Rendering needs no network. Save into the working folder unless the user names another place, because sandboxes often block writes elsewhere.

Inputs can be `.mmd` files, Markdown files (every ```` ```mermaid ```` block is rendered) or `-` for stdin. Each diagram gives `name.gif` and `name.png`, a still of the finished diagram.

| Option | Use |
|---|---|
| `-o DIR` | Output folder, the current one by default. Existing files with the same name are overwritten, so check first. |
| `--page landscape` | For a landscape doc, or when a diagram is too wide for portrait. |
| `--title "..."` | Heading inside the image. Usually leave it out, since a caption in the doc stays editable. |
| `--speed 1.5` | Faster playback. Accepts 0.1 to 20. |
| `--plays 0` | Loop forever. By default the GIF plays once, starting when it scrolls into view, then stops on the finished diagram. Any number of plays works. |
| `--pause 10` | With `--plays 0` or 2 and up: seconds to hold the finished diagram before the next loop (default 2, or 4 with a `%% final` note). |
| `--panel` | Show the panel (current step, reason, state table) on any diagram that has steps. |
| `--no-panel` | Hide the panel, which leaves more room for the diagram. |
| `--still` | PNG only. |

## Get a good result

1. If the diagram describes real code, read the code first and draw what it does.
2. Run the script and read its report. It gives the smallest text size at full page width and warns below 7.5pt. Act on that warning, because Docs shrinks images to the page and nobody can zoom a GIF easily. In order of preference: `--no-panel` if the panel isn't needed, shorten labels, use `flowchart TB` instead of `LR`, split into two diagrams, then `--page landscape`.
3. Open the PNG and look at it before handing over, if you can view images. If `ffmpeg` happens to be installed, `ffmpeg -ss 5 -i x.gif -frames:v 1 mid.png` lets you check a middle frame of an unusual diagram too.
4. Leave out emoji, because they come out blank or as a box. If the report names other characters that no font can draw, replace them with words.
5. Aim for under 30 seconds. A reader can't pause a GIF. Loop only if the user asks, because constant motion beside text is distracting.

Arrows animate in the order they are written in a flowchart, state, ER or class diagram, so order the lines the way you'd tell the story. Types without arrows between nodes (pie, gantt and so on) get a simple wipe.

## Panel: step, reason and state

By default the panel appears only when the diagram has the notes below. Add them when the point is how state changes, and leave them out otherwise, because the panel takes space from the diagram.

These work in sequence diagrams only. They are ordinary Mermaid comments, so the source still works everywhere else. Each applies to the message or note above it:

```
API->>DB: insert sync
%% set sync row = pending
%% why The upload is still in flight.
%% takes 1.5
```

`why` gives the reason for the step, `set` updates a value in the state table, and `takes` slows that step.

The finished diagram, which is also the PNG and the frame a GIF stops on, repeats the last step unless you add a final note. Use it to state the outcome. It works in every diagram type that has steps, and `why` and `set` lines after it apply to the finished diagram:

```
%% final Order complete
%% why Paid, made and handed over.
%% set order = collected
```

## Putting it in the doc

Tell the user: **Insert > Image > Upload from computer**, or drag the file in. The page setup should match `--page`. The first frame is the finished diagram, so an export that keeps only that frame still shows everything. For a doc that will mainly be printed, suggest the PNG.

Google's documented limits are under 50 MB, at most 25 megapixels, and PNG, JPEG or GIF. The script fails if either size limit is exceeded. Google does not say how animated frames count towards the pixel limit, so if Docs refuses a GIF, shorten it. Don't upload to the user's Drive unless they ask.

Pele has its own layout, so positions differ from other Mermaid renderers, and Mermaid themes and HTML labels don't apply. If there's a syntax error, it is printed with its line number: fix the source and rerun.
