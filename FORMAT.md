# Text format

A score is a plain UTF-8 text file. It is line oriented, one measure per block, so that diffs are readable
and a GUI can address one *measure × staff × voice* as one cell. The internal model (`src/model.ts`,
JSON-serializable) is the source of truth. The text format is a lossless serialization of it
(`node src/cli.ts import` followed by `render` gives the same result as rendering the MusicXML directly,
and `write(parse(text))` equals `text`).

```
# comment
title    "Gewitter"
subtitle "임윤찬 gewidmet"
composer "Philipp Naumann (2026)"
rights   "© Philipp Naumann, licensed under CC BY-SA 4.0"
page 210.1x296.9 margin=10 space=1.91         # mm: width x height, margin, staff space (= the global scale); optional numbers=all|none (measure numbers; default: per system) and multirests=on (draw runs of two or more empty measures, all staves `R`, as one multi-measure rest) and labels=<first>,<later> (staff labels: what the first system and the other systems show before their staves, `full` names, `abbr` abbreviations or `none`; e.g. labels=full,abbr) with labelsize=<staff spaces> (default 2)
staff s1 clef=F4 name="Piano" abbr="Pno."    # clef: G2, F4, C3, G2_8 (8 below), G2^8 (8 above); name and abbr are the staff labels (a name on the first staff of a brace or bracket is centered on the group when the others have none)
staff s2 clef=F4
brace s1 s2                                   # or: bracket a b c
tempocurve m1@0=1 m3@2=0.95 m6@0=1.05         # performance (optional, see below): tempo ratio, sustain pedal, una corda
sustain m1@0=0 m1@1=1 m2@0=0
soft m5@0-m6@2

m1 time=2/4 key=0                             # key = number of sharps (+) / flats (-)
  s1.1: 12:4(bracket,above,label=6){trem2{\tempo 4=115 \p g#3:4. a3:4.}}
  s2.1: \ped (d3:2~
m2
  s1.1: ...
m5 break=system barline=final                 # break=system|page (before this measure)
```

`space` is the global engraving scale (MuseScore calls it "page size"): everything is laid out in staff spaces, so changing it
rescales the music and re-flows measures, systems and pages, while the page size, margins and the point sizes of title and footer
stay fixed. `render --space <mm>` overrides it without editing the file.

Header attributes of a measure: `time=B/T`, `length=N/D` (the measure is shorter than its time signature: a pickup, or a short measure; the length is a fraction of a whole note; a pickup is the first measure, written `m0` and numbered 0, so the next one is 1), `key=N`, `break=system|page`, `barline=single|double|final|repeat-end`, `start=repeat` (a repeat sign at the start of the measure), `ending=1,2` (the measure is under a volta bracket for passes 1 and 2; adjacent measures with the same numbers share one bracket, closed by a hook when the last one has `barline=repeat-end`). A time signature holds until the next `time=`, except that a later volta (one whose numbers are all higher than those of the volta right before it) starts with the time in force before the earlier voltas of its group, since it is played after them; the restored signature is printed at its start.
The number in `m<N>` is only a label (the measure's number is its position). Lines indented by two spaces belong to the preceding measure: `<staff>.<voice>: <items>`.
Voice numbers are local to a staff (`s1.1`, `s1.2`, `s2.1`, ...). Every voice of a measure must fill the measure exactly
(use `s` spacers to skip time). `check` validates this.

## Events

| Element | Syntax | Example |
|---|---|---|
| Pitch | step, accidentals, octave (`c4` = middle C). `#` sharp, `b` flat, repeatable | `g#3` `eb5` `f##2` `bbb4` (b double-flat) |
| Duration | `:` + base (1 2 4 8 16 32 64 128) + dots (not on 128). The base is *sticky* within a line, dots are not | `c4:8. d4 e4:4` |
| Rest | `r` (visible), `s` (invisible spacer), `R` (whole-measure rest) | `r:8` `s:4` `R:2` |
| Displaced rest | `r@<pitch>` | `r@b4:4` |
| Chord | `<pitches>` then duration | `<c4 e4 g4>:2` |
| Tie | `~` after the duration of a single note; inside a chord after each tied pitch. A trailing `^` or `_` forces it above/below | `c4:2~ c4:4` `<c4~ e4>:2` `c4:2~_` |
| Slur | `(` before the first note, `)` after the last. Optional number (overlap), side `^` `_` and `/` to let the engraver skew the arc (by default it is symmetric unless something under it forces a skew) | `(c5:8 d5 e5)` `(2^c5 ... d5)2` `(^/c5 ... d5)` |
| Line | `&` before the first note, `;` after the second (any two notes of one system, also in other voices or staves; `&` and `;` pair by number). Optional number (lines that overlap in time need different ones), `&.` dashed. In a chord the end can sit on one pitch, written after it like a tie: `<c3 g3;>`, `<c5&2. e5>` (without it the line points at the chord as a whole) | `&c5:4 ... e3;` `&2.g4 ... c3;2` |
| Articulation | `->` accent, `-^` marcato, `-.` staccato (after the note; a trailing `^` or `_` forces them above/below, e.g. `c5:8-._`) | `c5:8->` |
| Accidental override | `!` force, `?` cautionary (after the pitch) | `c#4!` `e4?` |
| Expression | `{v=<velocity>,s=<shift>,g=<gate>}` after the pitch and its accidental override, before a chord pitch's tie; all three optional, in this order. See Expression below | `c4{v=64,s=-12}:4` `<c4{s=7} e4!{v=90}~ g4>:4` |
| Mordent, turn | `+mo` mordent (with line: main, lower neighbor, main), `+mi` inverted mordent (upper neighbor), `+tu` turn, `+ti` inverted turn; notes only, after any trill and before `+fm` | `e5:4+tu` |
| Trill, fermata | `+tr` (trill mark, notes only; `+tr#`, `+tr=`, `+trb` add a small sharp, natural or flat above it for the upper note; without one, playback uses the upper note of the key) and `+fm` (fermata, notes and rests) after the note, after any articulations; `+fms` short and `+fml` long fermata, `_` after it puts it below (`+fm_`, `+fms_`) | `c5:4->+tr+fm`, `r+fm`, `g4:2+fml_` |
| Lyrics | a quoted syllable after the note (after any `+tr`/`+fm`). A leading `-` joins it to the previous syllable of the word, a trailing `-` to the next one (`"Ly-"` `"-ri-"` `"-cs"`; `"word"` is a whole word). `v2` before the quote is verse 2 (verse 1 is the default), `_` after it an extender line (melisma). Notes only | `c5:4"Hel-" d5"-lo"v2"-ld"_` |
| Arpeggio | `\arp` before a chord | `\arp <c3 g3 e4>:8` |
| Grace notes | `\acc{…}` (slashed) or `\grace{…}` before a note; each grace note has an explicit value (8, 16, 32 …), no dots, no time in the measure | `\acc{d5:8} c5:4`, `\grace{b4:16 c5:16} d5:4` |
| No beam | `\nobeam` keeps a note out of the automatic beaming | `\nobeam c5:8 d5` |
| Stem override | `\stemup`, `\stemdown` (else automatic) | `\stemdown c5:4` |
| Cross-staff | `\staff <id>` draws the following events of the voice on that staff, until `\staff <home>` switches back (resets at each line) | `s2.1: [c3:16 e3 g3 \staff s1 c4 e4 g4] \staff s2 r:8` |

Pitches are written with sounding octave. Under an octave shift (`\8va`/`\8vb`) the engraver writes them an octave away;
you never write the shifted pitch yourself.

## Groups

| Element | Syntax | Meaning |
|---|---|---|
| Tuplet | `A:N{...}` — A notes in the time of N; durations inside are the *written* values | `3:2{c5:8 d5 e5}` |
| Tuplet options | `A:N(opts){ }` with `bracket`, `nobracket`, `nonum`, `above`, `below`, `label=K` | `6:4(nobracket,below){...}` |
| Beam group | `[...]` forces exactly these events (at least two notes) into one beam | `[c5:16 d5 e5 f5]` |
| Two-note tremolo | `tremN{...}` around exactly two notes, drawn with `N` beams between them | `trem2{c4:4 e4:4}` |

A cross-staff note keeps its voice (timing, slurs, ties' voice, beams, tuplets) but its head, clef, octave shift and accidentals belong to the staff it is drawn on.
A beam whose notes sit on two staves runs flat between them: stems of the upper staff point down, those of the lower staff up, and the gap between the staves grows to fit it.

Without explicit `[ ]`, eighth notes and shorter are beamed automatically per beat (and not across tuplet boundaries or rests);
write a group only where you want something else, and `\nobeam` to opt a note out. Tuplet brackets are omitted automatically when one
beam covers the whole group; `bracket`/`nobracket` override that. The importer writes only what differs from these defaults.

## Marks (before the event they apply to; at the end of a line they apply to the end of the measure)

| Mark | Syntax |
|---|---|
| Dynamics | `\pppp \ppp \pp \p \mp \mf \f \ff \fff \ffff \sf \sfz \fp \rfz ...`; `^`/`_` forces above/below, `=` puts it between the staves (centered in the gap; below the upper staff or above the lower one) |
| Hairpin | `\<` crescendo, `\>` diminuendo, `\!` end. With a number to overlap: `\<2` ... `\!2`. Optional `^`/`_` |
| Trill line | `\trill` starts the `tr` sign and wavy line, `\trilloff` ends it (may span measures); every note under the line is trilled in playback. The note needs no `+tr` |
| Pedal | `\ped` press, `\unped` release (a change is `\unped \ped`) |
| Octave shift | `\8va` (written an octave lower, line above), `\8vb` (line below), `\8off` ends it. May span measures |
| Clef change | `\clef G2`, `\clef F4`, ... (a change at the first note of a system becomes the system's clef) |
| Tempo | `\tempo 4=115`, `\tempo 4.=60` |
| Text | `\text "dolce"`, `^`/`_` for above/below, `=` between the staves (on the baseline of the dynamics there) |

A mark hangs on the event it is written before, in that event's voice (several voices may carry marks); a mark at the end of a line
hangs on the end of the voice's measure (the stop of a span that runs up to the barline). Deleting or replacing the event
removes its marks, and a hairpin loses both ends when one of them goes.

For hand-written scores there is also a mark line, which holds nothing but `@position` tokens and marks (positions in quarter notes;
1/4 = a 16th into the measure). The parser hangs each mark on the event starting there, or, inside an event, on the next one;
the writer never emits such lines:

```
  s1@: @1/4 \< @3/4 \!
```

## Expression and performance

How a score is played, as opposed to how it is written. None of it is drawn.

A head (one pitch of a note or chord) may carry expression in braces, directly after the pitch and its `!`/`?`:

| Key | Meaning |
|---|---|
| `v=` | MIDI velocity, an integer from 1 to 127. Without it the velocity follows the dynamics and hairpins. In a two-note tremolo `v=30/38/46/54` gives each stroke of the head its own velocity, in order (only the first counts outside a tremolo); when the head has another number of strokes, the list is stretched over them |
| `s=` | Displacement of the attack in milliseconds, negative for earlier (at most 2000 either way). It is applied after the tempo map, so it does not change with the tempo; a notated arpeggio (`\arp`) keeps its roll and the shift is added to it. An attack cannot move before the start of the piece, and a note keeps at least 10 ms. Grace notes are not shifted |
| `g=` | Gate, a factor from above 0 to 4 on the sounding length that the notation gives (`g=0.5` of a staccato note is half of the staccato length), counted from the played attack to the written end. Above 1 the note is held longer, but ends 1 ms before a new attack of the same key |

Only the first head of a tied chain counts (the tied heads after it are one sounding note); a tied head ignores `g`. In a
tremolo, `v` (unless it lists the strokes) and `s` apply to every stroke of the head and `g` is not used; without `v` each stroke follows the
dynamics and hairpins at its own time. A trill or ornament plays all its notes with the
velocity, shift and gate of its head.

The statements between the staves and the first measure give the performance of the whole piece, in positions `m<N>@<quarters>`
(measure N counted from 1, then the place in the measure in quarter notes: an integer or a fraction, as in a mark line; the end of
the measure is allowed). Points are in score order, strictly increasing:

| Statement | Meaning |
|---|---|
| `tempocurve <pos>=<ratio> ...` | A factor on the tempo (1: as notated, 0.9: ten percent slower), from 0.1 to 10: a monotone cubic spline through the points (it never overshoots them), held flat before the first and after the last. It multiplies the notated tempi and fermatas |
| `sustain <pos>=<value> ...` | The sustain pedal (CC64) from 0 (up) to 1 (down, in between: half pedal), straight lines between the points; up before the first point, held after the last until the end of the piece. The controller is sent in steps of one |
| `soft <from>-<to> ...` | Una corda pedal (CC67) down from `<from>` to `<to>`; regions in order and apart |

The pedal marks of the notation (`\ped`, `\unped`) are drawn but never played: the pedaling of the performance is independent
of them. Pedal events go to every MIDI channel in use.

## Layout directives

Breaks (`break=system|page`) are optional constraints. Without them the engraver chooses line and page breaks itself
(the importer drops MuseScore's automatic breaks unless `--keep-breaks` is given).
Everything else, such as x/y positions, stem directions, beam slopes, slur shapes, accidentals,
is computed. Overrides exist only where a human decision is needed (`\stemup`, `!`/`?`, slur side, tuplet placement).
