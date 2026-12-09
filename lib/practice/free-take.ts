import type { InputHit } from "../devices/input";
import { automatic, editGrid, freeBarTicks, freePpqn, interpretVoice, setSlot, splitAtBoundary, tickNumber,
  type Reading, type ScoreTick, type TimedStrike, type WrittenVoices } from "../music/rhythm";
import type { SongPosition } from "./scoring";
import { instruments, type Instrument, type MeasureHits, type Song } from "../music/song";

export const freeSong: Song = {
  id: "free", title: "Modo libre", bpm: 80, ppqn: freePpqn, timeSignature: [4, 4], bars: 1, hits: [],
};

export type EmptyBars = "repeat" | "keep";

export interface RecordedStrike extends InputHit {
  readonly id: number;
  readonly instrument: Instrument;
  readonly tick: number;
}

export interface TranscribedBar {
  readonly index: number;
  readonly reading: Reading;
  readonly voices: WrittenVoices;
  readonly hits: MeasureHits;
}

function byInstrument<T>(get: (instrument: Instrument) => T): Record<Instrument, T> {
  return { hihat: get("hihat"), snare: get("snare"), kick: get("kick") };
}

function writtenBar(index: number, reading: Reading, voices: WrittenVoices): TranscribedBar {
  const hits = byInstrument(instrument => voices[instrument].flatMap(group => group.slots.flatMap(slot =>
    slot.strikes.map(({ velocity }) => ({ instrument, tick: tickNumber(slot.tick), velocity })))));
  return { index, reading, voices, hits };
}

export class FreeTake {
  private readonly recorded: RecordedStrike[] = [];
  private readonly source = new Map<number, RecordedStrike[]>();
  private readonly projected = new Map<number, readonly RecordedStrike[]>();
  private readonly automaticBars = new Map<number, TranscribedBar>();
  private readonly edits = new Map<number, TranscribedBar>();
  private readonly history: { index: number; previous?: TranscribedBar }[] = [];
  private lastBar?: number;

  get strikes(): readonly RecordedStrike[] { return this.recorded; }
  get canUndo() { return this.history.length > 0; }

  strike({ pass, tick }: SongPosition, instrument: Instrument, hit: InputHit) {
    const absolute = pass * freeBarTicks + tick;
    const strike: RecordedStrike = { ...hit, control: { ...hit.control }, id: this.recorded.length, instrument, tick: absolute };
    this.recorded.push(strike);
    const bar = Math.max(0, Math.floor(absolute / freeBarTicks));
    const strikes = this.source.get(bar) ?? [];
    strikes.push(strike);
    this.source.set(bar, strikes);
    // A late delivery can change the spacing around either adjacent barline.
    for (let affected = Math.max(0, bar - 1); affected <= bar + 1; affected++) {
      this.projected.delete(affected);
      this.automaticBars.delete(affected);
    }
  }

  finish(lastBar: number) {
    this.lastBar = lastBar;
    this.automaticBars.clear();
  }

  measure(index: number): TranscribedBar {
    const edited = this.edits.get(index);
    if (edited) return edited;
    const existing = this.automaticBars.get(index);
    if (existing) return existing;
    const bar = this.interpret(index, automatic);
    this.automaticBars.set(index, bar);
    return bar;
  }

  measures(mode: EmptyBars = "repeat", current?: number): TranscribedBar[] {
    const bars = new Set<number>();
    for (const index of this.source.keys()) {
      if (this.project(index).length) bars.add(index);
      if (this.project(index + 1).length) bars.add(index + 1);
    }
    for (const [index, { hits }] of this.edits) {
      if (instruments.some(voice => hits[voice].length)) bars.add(index);
    }
    if (mode === "keep") {
      const last = current ?? [...bars].reduce((last, index) => Math.max(last, index), this.lastBar ?? 0);
      return Array.from({ length: last + 1 }, (_, index) => this.measure(index));
    }
    const shown = [...bars].filter(index => current === undefined || index <= current).sort((a, b) => a - b);
    if (!shown.length || (current !== undefined && shown.at(-1) !== current)) shown.push(current ?? 0);
    return shown.map(index => this.measure(index));
  }

  reinterpret(index: number, reading: Reading) {
    if (this.lastBar === undefined) return;
    this.update(this.interpret(index, reading));
  }

  edit(index: number, instrument: Instrument, tick: ScoreTick, action: "add" | "remove" | "move", to?: ScoreTick) {
    if (this.lastBar === undefined) return;
    const bar = this.measure(index);
    const groups = bar.voices[instrument];
    const grid = editGrid(groups, bar.reading).map(tickNumber);
    const position = tickNumber(tick);
    if (!grid.includes(position)) return;
    const at = (position: number) => groups.flatMap(group => group.slots)
      .find(({ tick }) => tickNumber(tick) === position)?.strikes ?? [];
    const strikes = at(position);
    if (action !== "add" && !strikes.length) return;
    if (action === "move" && (to === undefined || !grid.includes(tickNumber(to)) || tickNumber(to) === position)) return;

    let updated = setSlot(groups, tick, action === "add" ? [...strikes, { velocity: 96 }] : strikes.slice(0, -1));
    if (action === "move" && to !== undefined) {
      updated = setSlot(updated, to, [...at(tickNumber(to)), strikes.at(-1)!]);
    }
    this.update(writtenBar(index, bar.reading, { ...bar.voices, [instrument]: updated }));
  }

  undo() {
    const entry = this.history.pop();
    if (!entry) return;
    if (entry.previous) this.edits.set(entry.index, entry.previous);
    else this.edits.delete(entry.index);
    return entry.index;
  }

  clear() {
    this.recorded.length = 0;
    this.source.clear();
    this.projected.clear();
    this.automaticBars.clear();
    this.edits.clear();
    this.history.length = 0;
    this.lastBar = undefined;
  }

  private anticipated(index: number) {
    const previous = this.source.get(index - 1);
    if (!previous?.length) return [];
    const current = this.source.get(index) ?? [];
    return instruments.flatMap(instrument => {
      const before = previous.filter(strike => strike.instrument === instrument).sort((a, b) => a.tick - b.tick);
      const after = current.filter(strike => strike.instrument === instrument).sort((a, b) => a.tick - b.tick);
      const split = splitAtBoundary([...before, ...after], index * freeBarTicks);
      return before.slice(Math.min(split, before.length));
    });
  }

  private project(index: number) {
    const cached = this.projected.get(index);
    if (cached) return cached;
    const forward = new Set(this.anticipated(index + 1));
    const placed = [...this.anticipated(index), ...(this.source.get(index) ?? []).filter(strike => !forward.has(strike))];
    this.projected.set(index, placed);
    return placed;
  }

  private interpret(index: number, reading: Reading) {
    const strikes = this.project(index);
    const voices = byInstrument(instrument => {
      const hits: TimedStrike[] = strikes.filter(strike => strike.instrument === instrument)
        .map(({ tick, velocity, id }) => ({ tick: index ? tick - index * freeBarTicks : Math.max(0, tick), velocity, strikeId: id }));
      return interpretVoice(hits, reading, this.lastBar === undefined);
    });
    return writtenBar(index, reading, voices);
  }

  private update(bar: TranscribedBar) {
    this.history.push({ index: bar.index, previous: this.edits.get(bar.index) });
    this.edits.set(bar.index, bar);
  }
}
