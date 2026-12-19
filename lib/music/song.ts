export const instruments = ["hihat", "snare", "kick"] as const;
export type Instrument = (typeof instruments)[number];

export interface Hit {
  readonly tick: number;
  readonly instrument: Instrument;
  readonly velocity: number;
}

export type MeasureHits = Record<Instrument, Hit[]>;

// Both ends are zero-based bar indices and are included in the range.
export interface BarRange {
  readonly first: number;
  readonly last: number;
}

export interface SongSection {
  readonly id?: string;
  readonly name: string;
  readonly bars: number;
}

export const songCategories = ["songs", "practice", "warmup", "basics"] as const;
export type SongCategory = (typeof songCategories)[number];

export interface Song {
  readonly categories?: readonly SongCategory[];
  readonly id: string;
  readonly title: string;
  readonly artist?: string;
  readonly timeSignature: readonly [numerator: number, denominator: number];
  readonly bpm: number;
  readonly bars: number;
  readonly ppqn: number;
  readonly hits: readonly Hit[];
  readonly sections?: Readonly<Partial<Record<number, SongSection>>>;
}

export function measureTicks(ppqn: number, [numerator, denominator]: Song["timeSignature"]) {
  if (![ppqn, numerator, denominator].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new RangeError("Invalid meter or resolution");
  }
  const product = BigInt(ppqn) * 4n * BigInt(numerator);
  const divisor = BigInt(denominator);
  const ticks = Number(product / divisor);
  if (product % divisor || !Number.isSafeInteger(ticks)) {
    throw new RangeError("Measure length must be a safe integer");
  }
  return ticks;
}

export function songTicks(song: Song) {
  const total = measureTicks(song.ppqn, song.timeSignature) * song.bars;
  if (!Number.isSafeInteger(song.bars) || song.bars < 1 || !Number.isSafeInteger(total)) {
    throw new RangeError("Song length must be a positive safe integer");
  }
  return total;
}

export function validateSong(song: Song): Song {
  const total = songTicks(song);
  if (!song.id || !song.title || !Number.isFinite(song.bpm) || song.bpm <= 0) {
    throw new RangeError("Invalid song metadata");
  }
  let previous = -1;
  for (const hit of song.hits) {
    if (!Number.isSafeInteger(hit.tick) || hit.tick < 0 || hit.tick >= total || hit.tick < previous ||
        !instruments.includes(hit.instrument) || !Number.isInteger(hit.velocity) ||
        hit.velocity < 1 || hit.velocity > 127) {
      throw new RangeError("Invalid or unsorted hit");
    }
    previous = hit.tick;
  }
  return song;
}

export function groupMeasures(song: Song) {
  const length = measureTicks(song.ppqn, song.timeSignature);
  const bars = Array.from({ length: song.bars }, (): MeasureHits => ({
    hihat: [], snare: [], kick: [],
  }));
  for (const hit of song.hits) {
    const bar = Math.floor(hit.tick / length);
    bars[bar][hit.instrument].push({ ...hit, tick: hit.tick - bar * length });
  }
  return bars;
}
