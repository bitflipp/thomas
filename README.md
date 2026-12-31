<p align="center"><img src="build/icon.svg" alt="Thomas icon" width="128" height="128"></p>

# Thomas

A music notation typesetter and editor: scores written as plain text (or imported from MusicXML) are engraved to SVG and PDF with the Leland music font, and edited in the browser or as a desktop app.

The text format is lossless and line-oriented (one measure per block), so a score lives happily in Git and its diffs stay readable. The editor works on the same model: what you click and what you type end up in the same file.

The grammar of the text format is in [FORMAT.md](FORMAT.md).

## Features

**Engraving**
- Spacing, line and page breaking with justification, beams (automatic per beat or explicit), ties, slurs, tuplets, tremolos, cross-staff notes and beams
- Dynamics, hairpins, pedal, ottava, trills and trill lines, mordents and turns, fermatas, grace notes, articulations, tempo and text marks
- Repeats and voltas, multi-measure rests, pickup and short measures, clef, key and time changes (with courtesy clefs and time signatures at the end of a system)
- Lyrics with hyphens and extenders, staff labels (full names on the first system, abbreviations after), lines between notes of different voices or staves
- Collision checking of the result (`thomas check --collisions`), which the test suite runs on every change
- Output: one SVG per page, PDF through `rsvg-convert`, or print from the editor

**Editing**
- Keyboard note input with a caret: choose the pitch with the arrows, enter it with `W`, add chord tones with `Shift+W`; the score shows the would-be result (spacing, beams, rests) before you commit
- Entry from a MIDI keyboard (keys pressed together make a chord)
- Selection by click, marquee and measure ranges; drag notes to a new pitch; "select similar" to edit all elements of a kind at once
- A Properties panel for whatever is selected, undo/redo, copy and paste of notes, marks and whole measures
- An overview strip with one bar per measure, landmarks, and a hover preview of any system
- Layers that point at problems in the score: consecutive fifths, octaves and unisons (certain and possible ones, in red and orange) and redundant clef changes, stepped through with `F8`

**Playback and expression**
- Playback over Web MIDI, with dynamics and hairpins, to a hardware or software instrument
- An Expression pane (a piano roll under the score) for how the piece is played: each note's velocity, attack timing and length, rolled chords, a tempo curve, and the sustain and una corda pedals, independent of the notated pedal marks
- Everything is kept in the score file, so it is versioned and copied along with the notes; `thomas import-rendition` takes over a rendition made with Pianizer

**Import**
- MusicXML: tuplets, beams, grace notes, lyrics, repeats, ornaments and staff labels are rebuilt into the model; MuseScore's positions and automatic breaks are dropped so that Thomas lays the score out itself

## Getting started

Requirements:
- Node.js 22.18 or newer (TypeScript runs directly through type stripping, so there is no build step for the CLI)
- `rsvg-convert` (librsvg) for PDF output and for regenerating the icon
- A modern browser for the editor (Web MIDI for playback and MIDI input), or Electron for the desktop app, plus [just](https://just.systems) for its recipes

```
git clone https://github.com/bitflipp/thomas.git
cd thomas
npm install
```

### Command line

```
node src/cli.ts render test/fixtures/study.txt out/study --pdf     # out/study-N.svg and out/study.pdf
node src/cli.ts import piece.musicxml out/piece.txt                # MusicXML to the text format
node src/cli.ts check piece.txt                                    # validate measure lengths
node src/cli.ts check piece.txt --parallels --clefs --rests --accidentals  # list consecutive fifths/octaves, redundant clefs, unclear rests, courtesy accidentals
node src/cli.ts check piece.txt --collisions --mark out/mk         # list overlaps; out/mk-N.svg boxes them in red
```

`render` also takes MusicXML directly, `--space <mm>` to rescale and `--no-breaks` to ignore the file's breaks. Run `node src/cli.ts` without arguments for all commands and options.

### Editor in the browser

```
npm run ui                          # Vite dev server
npm run ui:build                    # static build in out/ui
python3 -m http.server -d out/ui    # serve it with any static server
```

### Desktop app (Electron)

```
npm run app           # build and start (or: just run-electron)
just install-desktop  # add a launcher and icon under ~/.local/share
```

The launcher points at this checkout, so Thomas shows up in your application launcher; run it again after moving the checkout.

### Shortcuts

A selection of the most used keys; press `?` in the editor for the full list.

| Key | Action |
|---|---|
| `N` / `V` / `Esc` | Note input / select |
| `1`–`8` | Duration, whole to 128th (of the selection, or of the next note) |
| `.` or `Q` | Cycle dots |
| `↑` / `↓`, `Ctrl` `↑` / `↓` | Note input: move the next note a step / an octave. Selection: a semitone / an octave (`Shift`: a letter name) |
| `W` / `Shift+W` | Enter the next note / add it to the chord just entered |
| `R` | Enter a rest |
| `Shift+1`–`4` | Voice for new notes |
| `Alt+1`–`4` | Move the selected notes to that voice |
| `T` / `S` | Tie / slur |
| `F` / `Shift+T` | Toggle fermata / trill |
| `X` | Cycle the stem: up, down, automatic |
| `Delete` | Notes become rests; marks, slurs and tuplets are removed |
| `Space` / `Home` | Play or stop / back to the start |
| `F8` / `Shift+F8` | Next / previous finding of the chosen layer |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+C` / `X` / `V` | Copy / cut / paste |
| `Ctrl+I` | Show or hide the Properties panel |
| `Ctrl+Space` or `Ctrl+M` | Switch between the score and the Expression pane |
| `Ctrl+G` | Go to measure |
| `Ctrl` `+` / `-` | Zoom in / out |

## Development

```
npm test            # all tests (node --test)
npm run lint        # Biome (format, lint, import order) and tsc --noEmit
npm run lint:fix    # apply safe fixes and formatting
```

There is no build step: `src/` is plain TypeScript run by Node, the editor (`ui/`) is Preact built by Vite, and `electron/` wraps it for the desktop. Architecture notes are in [AGENTS.md](AGENTS.md), planned work in [ROADMAP.md](ROADMAP.md).

## AI assistance

Parts of this project were written with AI assistance (Claude Sonnet 5.5).

## License

MIT ([LICENSE](LICENSE)). The bundled Leland font is by MuseScore BVBA under the SIL Open Font License 1.1 ([fonts/leland/LICENSE.txt](fonts/leland/LICENSE.txt)).
