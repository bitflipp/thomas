# Roadmap

Planned features, in the suggested order. Each item names the layers it touches (model, text format, MusicXML import, engraver, editor, playback); every feature has to go through all of them, with `FORMAT.md` updated and a round-trip test in `test/roundtrip.test.ts`. `AGENTS.md` describes how the finished features work.

Done so far:
- **Notation:** grace notes, fermatas, trills with upper-note accidental, trill lines, mordents and turns, multi-measure rests, repeats and voltas, lyrics, pickup and short measures, staff labels, lines between notes (across voices and staves, attachable to one chord tone), courtesy time signatures at the end of a system, forced tie sides, symmetric and skewed slurs.
- **Editor:** keyboard note input with a caret and the would-be score, MIDI keyboard step entry, range selection of measures, copy and paste with marks and graces, moving notes to another voice, the overview strip, analysis layers (parallel fifths, octaves and unisons; redundant clefs) with F8 stepping.
- **Expression and playback:** dynamics and hairpins, fermata holds, velocity, shift and gate per head (velocities per tremolo stroke), tempo, sustain and una corda curves, the Expression pane (piano roll, curve lanes, note tools), import of a Pianizer rendition, playback on one MIDI channel by default with thinned pedal ramps.
- **Desktop app:** the Electron wrapper with native open, save and PDF; the plain browser build.

## 1. Multi-measure rests (done, except the items below)
Engraving only, switched on with `multirests=on` (Score tab: "Multi-rests"; a MusicXML `<multiple-rest>` turns it on at import). Open follow-ups:
- A minimum run length setting (now two, `multirest.ts`) and a bar style with a wide H-bar or church-rest symbols for long runs.
- Selecting a swallowed measure in the editor: clicking the bar selects the first measure of the run; the others have no width on the page.
- Marks inside a run (rehearsal marks, tempo changes) end the run for now; a rehearsal mark could sit over the bar.

## 2. Repeats and voltas (done, except the items below)
Repeat signs (`Measure.repeatStart`, `barline=repeat-end`) and voltas (`Measure.ending`) are in the model, text format, MusicXML importer, engraver (`drawRepeatBar` in `finalize.ts`, `volta.ts`) and editor.
- **Open:** repeat counts (`x3`), segno, coda and D.C./D.S. text jumps; `dashed`/`heavy-light` MusicXML barline styles; a start repeat at a system start is drawn after the clef and signatures, not before them.
- **Playback (decided against for now):** repeats and voltas are ignored, the piece plays once front to back. An unrolled play order with a tick map back to the score would be the way, if it is ever needed.

## 3. Lyrics (done, except the items below)
`NoteEvent.lyrics` (`Syllable`: verse, text, syllabic, extend) in the model, text format (`"Ly-"v2"Wor-"_` after the note), MusicXML importer, engraver (`engrave/lyrics.ts`, `separateLyrics` in `spacing.ts`, widths from `textmetrics.ts`) and editor (`setSyllable`, the Lyric box in Properties). Hyphens stay clear of barlines.
- **Open:** a lyric tool on the score (click a syllable, drag); verse numbers before the first syllable; hyphens and extenders across a system break (only a short stub is drawn now); lyrics under cross-staff notes and with several voices on a staff; playback none.
- **Placement:** lyrics are drawn before the other marks, so a dynamic "below" a lyric staff lands under the lyrics (`^` puts it above); a setting for the order of lyrics and dynamics would help vocal scores.
- **Entry:** chord notes take one syllable for the whole chord; a "select similar" kind for lyrics; skipping a tied note is automatic, a manual override is not possible.

## 4. Note input (done, except the items below)
Keyboard input with a caret (`ui/caret.ts`) and MIDI step entry (`ui/midiin.ts`, `src/editor/stepentry.ts`).
- **Keyboard:** ties across a barline when a note does not fit; tuplets from the keyboard.
- **MIDI keyboard:** rests, ties and sustain-pedal handling from the keyboard, other voices than the selected one, real-time recording.
- **Pickup measures:** a "split here" command that turns the start of a measure into a pickup.

## 5. Analysis layers (done, except the items below)
Parallels (`src/analysis/parallels.ts`) and redundant clefs (`src/analysis/clefs.ts`) as layers in the editor and in `thomas check`.
- **Open:** other kinds of voice-leading errors (hidden or direct fifths and octaves); dismissing a single finding.

## Smaller follow-ups
- **Grace notes:** choosing the position among several graces of one note (the tool appends), moving a grace note to another note by dragging, a shortcut key for graces.
- **Trills:** playback takes the upper note from `trillAcc` or the key; accidentals earlier in the measure are not considered. An accidental over a trill line is missing, and a note's own `+tr` inside a trill line is drawn twice. Other ornaments (schleifer, tremblement, ...) would follow the pattern of mordent and turn (`NoteEvent.ornament`).
- **Fermata:** fermata on barlines, the other MusicXML shapes (double-angled, double-square, half-curve ...).
- **Playback:** `sf`/`fp` are not shaped within a note. No built-in synth (decided against).
- **Pianizer import:** only tested on projects built from the score itself, not on a real Pianizer file.
- **Overview strip:** page thumbnails (they would have to be drawn in idle chunks: all pages at once took about 0.75 s in the browser).
- **Model:** multi-staff parts beyond the model's own limits.

## Gaps in the finished features
- A volta bracket across a system break and a repeat start inside a multi-measure rest run are untested.

## Per-feature checklist
1. Model field and `validate`.
2. Text writer and parser (lossless), `FORMAT.md`.
3. MusicXML importer.
4. Engraver: tag prims (`tagFrom`), skyline, collision `ALLOW` pairs, `measureSignature` if records change.
5. Editor: commands in `commands.ts`, hit testing, Properties, shortcuts.
6. Playback if it affects sound or time.
7. Tests (round trip, engraving prims, collisions, editor, incremental) and docs.
