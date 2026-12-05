import { Annotation, Barline, Beam, Formatter, Fraction, Renderer, Stave, StaveNote, Stem, Tuplet, Voice } from "vexflow/bravura";
import { instruments, type Hit, type MeasureHits, type Song } from "./song";
import { noteMarkKey } from "./take";

const staffHeight = 150;

interface EngravedNote {
  tick: number;
  note: StaveNote;
}

export interface MeasureLayout {
  bar: number;
  x: number;
  width: number;
  hits: MeasureHits;
  final: boolean;
}

export interface Position {
  tick: number;
  x: number;
}

export interface EngravedMeasure {
  positions: Position[];
  heads: Map<string, SVGElement>;
}

const keys = { hihat: "g/5/x2", snare: "c/5", kick: "f/4" };
const repeatLabels = { hihat: "HH", snare: "R", kick: "B" };

function writeNote(hits: readonly Hit[], duration: number, lower: boolean, wholeRest = false) {
  const noteKeys = [...new Set(hits.map(hit => keys[hit.instrument]))];
  const note = new StaveNote({
    clef: "percussion",
    keys: noteKeys.length ? noteKeys : ["b/4"],
    duration: hits.length ? String(duration) : `${duration}r`,
    stemDirection: lower ? Stem.DOWN : Stem.UP,
    alignCenter: wholeRest,
    restLine: hits.length || wholeRest ? undefined : lower ? 0 : 3,
  });
  if (hits.length > noteKeys.length) {
    const label = instruments.flatMap(instrument => {
      const count = hits.filter(hit => hit.instrument === instrument).length;
      return count > 1 ? [`${noteKeys.length > 1 ? repeatLabels[instrument] : ""}×${count}`] : [];
    }).join(" ");
    note.addModifier(new Annotation(label)
      .setFont("Reddit Mono Variable", 11)
      .setVerticalJustification(lower ? "bottom" : "top")
      .setTextBaseline(lower ? 145 : 12));
  }
  return note;
}

function writeVoice(hits: readonly Hit[], song: Song, length: number, lower: boolean, wholeRest: boolean) {
  const [beats, unit] = song.timeSignature;
  // Work in scaled integers so even a fractional beat boundary retains its
  // exact position relative to the song's integer hit ticks.
  const beatUnits = song.ppqn * 4;
  const wholeUnits = beatUnits * unit;
  const attacks = new Map<number, Hit[]>();
  for (const hit of hits) {
    const position = hit.tick * unit;
    const simultaneous = attacks.get(position) ?? [];
    simultaneous.push(hit);
    attacks.set(position, simultaneous);
  }
  const attackPositions = [...attacks.keys()].sort((a, b) => a - b);
  const notes: EngravedNote[] = [];
  const tuplets: Tuplet[] = [];

  if (wholeRest) {
    const note = writeNote([], 1, lower, true);
    const ratio = new Fraction(length, beatUnits).simplify();
    note.applyTickMultiplier(ratio.numerator, ratio.denominator);
    notes.push({ tick: 0, note });
  } else {
    for (let beat = 0; beat < beats; beat++) {
      const start = beat * beatUnits;
      const end = start + beatUnits;
      const positions = attackPositions.filter(position => position >= start && position < end);
      const subdivision = positions.some(position => (position - start) * 4 % beatUnits !== 0)
        ? [3, 5, 7, 6, 10, 14].find(count =>
          positions.every(position => (position - start) * count % beatUnits === 0))
        : undefined;
      if (subdivision) {
        const occupied = 2 ** Math.floor(Math.log2(subdivision));
        const group = Array.from({ length: subdivision }, (_, step) => {
          const position = start + step * beatUnits / subdivision;
          const note = writeNote(attacks.get(position) ?? [], occupied * unit, lower);
          return { tick: position / unit, note };
        });
        tuplets.push(new Tuplet(group.map(({ note }) => note), {
          numNotes: subdivision,
          notesOccupied: occupied,
          location: lower ? Tuplet.LOCATION_BOTTOM : Tuplet.LOCATION_TOP,
        }));
        notes.push(...group);
      } else {
        if (positions[0] !== start) positions.unshift(start);
        for (const [index, position] of positions.entries()) {
          const span = (positions[index + 1] ?? end) - position;
          const duration = Math.min(128, 2 ** Math.ceil(Math.log2(wholeUnits / span)));
          const note = writeNote(attacks.get(position) ?? [], duration, lower);
          // A syncopated or mixed subdivision may span a nonstandard duration.
          // Format from its exact fraction even when the notehead uses a standard value.
          const ratio = new Fraction(span, wholeUnits).simplify().multiply(duration).simplify();
          note.applyTickMultiplier(ratio.numerator, ratio.denominator);
          notes.push({ tick: position / unit, note });
        }
      }
    }
  }
  const tickables = notes.map(({ note }) => note);
  const voice = new Voice({ numBeats: beats, beatValue: unit }).addTickables(tickables);
  const beams = Beam.generateBeams(tickables, { groups: [new Fraction(1, unit)], maintainStemDirections: true });
  return { voice, notes, beams, tuplets };
}

export function engraveRow(host: HTMLDivElement, measures: readonly MeasureLayout[], width: number, song: Song, length: number) {
  const renderer = new Renderer(host, Renderer.Backends.SVG).resize(width, staffHeight);
  const context = renderer.getContext();
  context.setFillStyle("#1a1917").setStrokeStyle("#1a1917");
  host.querySelector("svg")?.setAttribute("aria-hidden", "true");

  return measures.map(({ bar, x, width, hits, final }, index): EngravedMeasure => {
    const stave = new Stave(x, 21, width, { clef: "percussion" }).setContext(context);
    if (index > 0) stave.setBegBarType(Barline.type.NONE);
    if (bar === 0) {
      stave.addClef("percussion").addTimeSignature(song.timeSignature.join("/"));
    }
    if (final) stave.setEndBarType(Barline.type.END);
    stave.draw();

    const upper = [...hits.hihat, ...hits.snare];
    const empty = !upper.length && !hits.kick.length;
    const parts = [writeVoice(upper, song, length, false, empty)];
    if (!empty) parts.push(writeVoice(hits.kick, song, length, true, false));
    const voices = parts.map(({ voice }) => voice);
    const formatter = new Formatter().joinVoices(voices);
    formatter.formatToStave(voices, stave);
    for (const { voice, beams, tuplets } of parts) {
      voice.draw(context, stave);
      for (const beam of beams) beam.setContext(context).draw();
      for (const tuplet of tuplets) tuplet.setContext(context).draw();
    }

    const heads = new Map<string, SVGElement>();
    const anchors = new Map<number, { x: number; rest: boolean }>();
    for (const { notes } of parts) {
      for (const { tick, note } of notes) {
        const current = anchors.get(tick);
        const rest = note.isRest();
        if (!rest) {
          for (const [index, key] of note.getKeys().entries()) {
            const instrument = instruments.find(instrument => keys[instrument] === key);
            const element = note.noteHeads[index]?.getSVGElement();
            if (instrument && element) heads.set(noteMarkKey(tick, instrument), element);
          }
        }
        if (!current || (current.rest && !rest)) {
          const center = (note.getNoteHeadBeginX() + note.getNoteHeadEndX()) / 2;
          anchors.set(tick, { x: empty ? stave.getNoteStartX() : center, rest });
        }
      }
    }
    anchors.set(length, { x: x + width - 1, rest: false });
    const positions = [...anchors].sort(([a], [b]) => a - b).map(([tick, anchor]) => ({ tick, x: anchor.x - x }));
    return { positions, heads };
  });
}
