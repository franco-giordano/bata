import { Annotation, Barline, Beam, Dot, Formatter, Fraction, Renderer, Stave, StaveNote, Stem, Tuplet, Voice, type Note } from "vexflow/bravura";
import type { TranscribedBar } from "../practice/free-take";
import { freeBarTicks, freePpqn, tickNumber, type RhythmGroup } from "../music/rhythm";
import { instruments, type Hit, type Instrument, type MeasureHits, type Song } from "../music/song";
import { noteMarkKey } from "../practice/take";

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
  transcription?: TranscribedBar;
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
const referenceStyle = { fillStyle: "var(--reference)", strokeStyle: "var(--reference)" };

const shortestDuration = 128;
const straightValues: { duration: number; dots: number; units: number }[] = [];
for (let duration = 1; duration <= shortestDuration; duration *= 2) {
  const units = shortestDuration / duration;
  straightValues.push({ duration, dots: 0, units });
  if (units >= 2) straightValues.push({ duration, dots: 1, units: units * 3 / 2 });
  if (units >= 4) straightValues.push({ duration, dots: 2, units: units * 7 / 4 });
}
straightValues.sort((a, b) => b.units - a.units);

function styleReferenceNotes({ notes, beams, tuplets }: {
  notes: EngravedNote[]; beams: Beam[]; tuplets: Tuplet[];
}, referenceKeys: ReadonlySet<string>) {
  const referenceNotes = new Set<Note>();
  for (const { note } of notes) {
    if (note.isRest()) continue;
    const noteKeys = note.getKeys();
    for (const [index, key] of noteKeys.entries()) {
      if (referenceKeys.has(key)) note.setKeyStyle(index, referenceStyle);
    }
    for (const dot of Dot.getDots(note)) {
      const index = dot.getIndex();
      if (index !== undefined && referenceKeys.has(noteKeys[index])) dot.setStyle(referenceStyle);
    }
    if (noteKeys.every(key => referenceKeys.has(key))) {
      referenceNotes.add(note);
      note.setStemStyle(referenceStyle);
      note.setFlagStyle(referenceStyle);
    }
  }

  if (!referenceNotes.size) return;
  const isReferenceOrRest = (note: Note) => note.isRest() || referenceNotes.has(note);
  if (notes.every(({ note }) => isReferenceOrRest(note))) {
    for (const { note } of notes) {
      if (note.isRest()) note.setStyle(referenceStyle);
    }
  }
  for (const group of [...beams, ...tuplets]) {
    if (group.getNotes().every(isReferenceOrRest)) group.setStyle(referenceStyle);
  }
}

function writeNote(hits: readonly Hit[], duration: number, lower: boolean, wholeRest = false, restLine?: number, dots = 0) {
  const noteKeys = [...new Set(hits.map(hit => keys[hit.instrument]))];
  const note = new StaveNote({
    clef: "percussion",
    keys: noteKeys.length ? noteKeys : ["b/4"],
    duration: hits.length ? String(duration) : `${duration}r`,
    dots,
    stemDirection: lower ? Stem.DOWN : Stem.UP,
    alignCenter: wholeRest,
    restLine: hits.length || wholeRest ? undefined : restLine ?? (lower ? 0 : 3),
  });
  // VexFlow defaults stems to black independently of the SVG context.
  note.setStemStyle({ strokeStyle: "var(--notation)" });
  for (let index = 0; index < dots; index++) Dot.buildAndAttach([note], { all: true });
  if (hits.length > noteKeys.length) {
    const label = instruments.flatMap(instrument => {
      const count = hits.filter(hit => hit.instrument === instrument).length;
      return count > 1 ? [`${noteKeys.length > 1 ? repeatLabels[instrument] : ""}×${count}`] : [];
    }).join(" ");
    note.addModifier(new Annotation(label)
      .setFont("Reddit Mono Variable", 11)
      .setVerticalJustification(lower ? "bottom" : "top")
      .setTextBaseline(restLine === undefined ? lower ? 145 : 12 : undefined));
  }
  return note;
}

function appendStraightSpan(notes: EngravedNote[], hits: readonly Hit[], position: number, span: number, wholeUnits: number,
  beatValue: number, lower: boolean) {
  const units = span * shortestDuration / wholeUnits;
  if (!Number.isInteger(units)) {
    const duration = Math.min(shortestDuration, 2 ** Math.ceil(Math.log2(wholeUnits / span)));
    const note = writeNote(hits, duration, lower);
    // Arbitrary subdivisions still need exact spacing for the transport playhead.
    const ratio = new Fraction(span, wholeUnits).simplify().multiply(duration).simplify();
    note.applyTickMultiplier(ratio.numerator, ratio.denominator);
    notes.push({ tick: position / beatValue, note });
    return;
  }

  for (let elapsed = 0; elapsed < units;) {
    const { duration, dots, units: used } = straightValues.find(value => value.units <= units - elapsed)!;
    const tick = (position + elapsed * wholeUnits / shortestDuration) / beatValue;
    // A drum hit has a single attack. Rests show any remaining part of the span.
    const note = writeNote(elapsed === 0 ? hits : [], duration, lower, false, undefined, dots);
    notes.push({ tick, note });
    elapsed += used;
  }
}

export function writeGuidedVoice(hits: readonly Hit[], song: Song, length: number, lower: boolean, wholeRest: boolean) {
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
          appendStraightSpan(notes, attacks.get(position) ?? [], position, span, wholeUnits, unit, lower);
        }
      }
    }
  }
  const tickables = notes.map(({ note }) => note);
  const voice = new Voice({ numBeats: beats, beatValue: unit }).addTickables(tickables);
  const beams = Beam.generateBeams(tickables, { groups: [new Fraction(1, unit)], maintainStemDirections: true });
  return { voice, notes, beams, tuplets };
}

interface TranscribedPart {
  instruments: Instrument[];
  groups: readonly RhythmGroup[];
  lower: boolean;
  restLine: number;
  bracketOffset: number;
}

function sameRhythm(first: readonly RhythmGroup[], second: readonly RhythmGroup[]) {
  return first.length === second.length && first.every(({ span, ratio }, index) =>
    span === second[index].span && ratio?.count === second[index].ratio?.count);
}

function writeTranscribedPart(part: TranscribedPart, bar: TranscribedBar, alone: boolean) {
  const { instruments, groups, lower, restLine, bracketOffset } = part;
  const notes: EngravedNote[] = [];
  const tuplets: Tuplet[] = [];
  const beams: Beam[] = [];
  let straight: StaveNote[] = [];
  const beam = (tickables: StaveNote[], span: number) => {
    beams.push(...Beam.generateBeams(tickables, {
      groups: [new Fraction(span, freeBarTicks).simplify()], maintainStemDirections: true,
    }));
  };
  for (const [index, { start, span, value, ratio, slots }] of groups.entries()) {
    const hits = slots.map((slot, step): Hit[] => instruments.flatMap(instrument =>
      bar.voices[instrument][index].slots[step].strikes.map(({ velocity }) =>
        ({ instrument, velocity, tick: tickNumber(slot.tick) }))));
    if (start % freePpqn === 0 || ratio) {
      beam(straight, freePpqn);
      straight = [];
    }
    if (ratio && hits.some(slot => slot.length)) {
      const members = slots.map(({ tick }, step) =>
        ({ tick: tickNumber(tick), note: writeNote(hits[step], value, lower, false, restLine) }));
      const tickables = members.map(({ note }) => note);
      const tuplet = new Tuplet(tickables, {
        numNotes: ratio.count, notesOccupied: ratio.occupied, ratioed: ratio.count !== 3,
        location: lower ? Tuplet.LOCATION_BOTTOM : Tuplet.LOCATION_TOP, yOffset: bracketOffset,
      });
      beam(tickables, span);
      tuplet.setBracketed(true);
      tuplets.push(tuplet);
      notes.push(...members);
    } else {
      const duration = value / (ratio?.occupied ?? 1);
      const note = writeNote(hits[0], duration, lower, alone && span === freeBarTicks && !hits[0].length, restLine);
      notes.push({ tick: start, note });
      straight.push(note);
    }
  }
  beam(straight, freePpqn);
  const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickables(notes.map(({ note }) => note));
  return { voice, notes, beams, tuplets };
}

function writeTranscription(bar: TranscribedBar) {
  const { voices, hits } = bar;
  const active = instruments.filter(instrument => hits[instrument].length);
  if (!active.length) {
    const note = writeNote([], 1, false, true);
    const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickable(note);
    return [{ voice, notes: [{ tick: 0, note }], beams: [], tuplets: [] }];
  }

  const parts: TranscribedPart[] = [];
  for (const instrument of active) {
    const matching = instrument === "snare" && parts.find(part => sameRhythm(part.groups, voices.snare));
    if (matching) {
      matching.instruments.push(instrument);
    } else {
      parts.push({
        instruments: [instrument], groups: voices[instrument], lower: instrument === "kick",
        restLine: instrument === "hihat" ? 4 : instrument === "snare" ? 2 : 0,
        bracketOffset: instrument === "hihat" && hits.snare.length ? -18 : 0,
      });
    }
  }
  return parts.map(part => writeTranscribedPart(part, bar, parts.length === 1));
}

export function engraveRow(host: HTMLDivElement, measures: readonly MeasureLayout[], width: number, song: Song,
  length: number, referenceInstruments?: ReadonlySet<Instrument>) {
  const renderer = new Renderer(host, Renderer.Backends.SVG).resize(width, measures[0].transcription ? 188 : staffHeight);
  const context = renderer.getContext();
  context.setFillStyle("var(--notation)").setStrokeStyle("var(--notation)");
  host.querySelector("svg")?.setAttribute("aria-hidden", "true");
  const referenceKeys = referenceInstruments && new Set([...referenceInstruments].map(instrument => keys[instrument]));

  return measures.map(({ bar, x, width, hits, final, transcription }, index): EngravedMeasure => {
    const stave = new Stave(x, transcription ? 42 : 21, width, { clef: "percussion" }).setContext(context);
    if (index > 0) stave.setBegBarType(Barline.type.NONE);
    if (bar === 0) {
      stave.addClef("percussion").addTimeSignature(song.timeSignature.join("/"));
    }
    if (final) stave.setEndBarType(Barline.type.END);
    stave.draw();

    const upper = [...hits.hihat, ...hits.snare];
    const empty = !upper.length && !hits.kick.length;
    const parts = transcription ? writeTranscription(transcription) : [writeGuidedVoice(upper, song, length, false, empty)];
    if (!transcription && !empty) parts.push(writeGuidedVoice(hits.kick, song, length, true, false));
    const voices = parts.map(({ voice }) => voice);
    const formatter = new Formatter().joinVoices(voices);
    formatter.formatToStave(voices, stave);
    for (const part of parts) {
      const { voice, beams, tuplets } = part;
      if (referenceKeys?.size) styleReferenceNotes(part, referenceKeys);
      voice.draw(context, stave);
      for (const beam of beams) beam.setContext(context).drawWithStyle();
      for (const tuplet of tuplets) tuplet.setContext(context).drawWithStyle();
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
            if (!instrument || !element) continue;
            element.dataset.instrument = instrument;
            heads.set(noteMarkKey(tick, instrument), element);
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
