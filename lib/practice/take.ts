import { emptyTotals, type Feedback, type Grade, type SongPosition, type Totals } from "./scoring";
import { measureTicks, type BarRange, type Hit, type Instrument, type Song } from "../music/song";

export const noteMarkKey = (tick: number, instrument: Hit["instrument"]) => `${tick}:${instrument}`;

export interface ScoreMark {
  tick: number;
  instrument: Hit["instrument"];
  grade: Grade;
  floating?: boolean;
}

export interface TakeEvent {
  feedback: Feedback;
  tick: number;
  writtenTick?: number;
}

export interface TakeBar {
  events: TakeEvent[];
  totals: Totals;
}

export interface TakePass {
  pass: number;
  firstBar: number;
  bars: TakeBar[];
  totals: Totals;
}

export interface Take {
  passes: readonly TakePass[];
  playedInstruments: ReadonlySet<Instrument>;
}

export function liveMarks(song: Song, feedback: readonly Feedback[]): ScoreMark[] {
  return feedback.flatMap(event => {
    const tick = event.targetIndex === undefined ? event.played?.tick : song.hits[event.targetIndex].tick;
    return tick === undefined ? [] : [{
      tick, instrument: event.instrument, grade: event.grade, floating: event.grade === "extra",
    }];
  });
}

export function buildTake(song: Song, log: readonly Feedback[], end: SongPosition, {
  range, startBar = range?.first ?? 0,
}: { range?: BarRange; startBar?: number } = {}): Take {
  const length = measureTicks(song.ppqn, song.timeSignature);
  const rangeStart = range?.first ?? 0;
  const rangeEnd = range?.last ?? song.bars - 1;
  const playedInstruments = new Set(log.flatMap(feedback => feedback.played ? [feedback.instrument] : []));
  const passes = new Map<number, TakePass>();
  function getPass(pass: number) {
    let result = passes.get(pass);
    if (!result) {
      const firstBar = pass === 0 ? startBar : rangeStart;
      const lastBar = pass < end.pass ? rangeEnd :
        pass > end.pass ? firstBar : Math.min(rangeEnd, Math.floor(end.tick / length));
      result = { pass, firstBar, totals: { ...emptyTotals }, bars: Array.from({ length: lastBar - firstBar + 1 }, () => ({
        events: [], totals: { ...emptyTotals },
      })) };
      passes.set(pass, result);
    }
    return result;
  }

  for (const feedback of log) {
    const target = feedback.targetIndex === undefined ? undefined : song.hits[feedback.targetIndex];
    const tick = target?.tick ?? feedback.played?.tick;
    if (tick === undefined) continue;
    const pass = getPass(feedback.pass);
    const bar = Math.floor(tick / length);
    const bucket = pass.bars[bar - pass.firstBar];
    if (!bucket || !playedInstruments.has(feedback.instrument)) continue;
    // Matched hits follow the target rhythm. Extras are written to the nearest
    // sixteenth within their measure while the report keeps the original onset.
    const grid = song.ppqn / 4;
    const slot = Math.min(Math.round((tick - bar * length) / grid), Math.ceil(length / grid) - 1);
    const writtenTick = feedback.played ? target?.tick ?? bar * length + Math.min(length - 1, Math.round(slot * grid)) : undefined;
    bucket.events.push({ feedback, tick, writtenTick });
    bucket.totals[feedback.grade]++;
    pass.totals[feedback.grade]++;
  }

  if (!passes.size) getPass(end.pass);
  for (const pass of passes.values()) {
    for (const bar of pass.bars) bar.events.sort((a, b) => a.tick - b.tick);
  }
  return { passes: [...passes.values()].sort((a, b) => a.pass - b.pass), playedInstruments };
}
