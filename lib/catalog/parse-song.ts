import { instruments, measureTicks, validateSong, type Hit, type MeasureCue, type Song } from "../music/song";

function fields(value: unknown, at: string, allowed?: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${at} must be an object`);
  }
  if (allowed) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) throw new Error(`${at} has an unknown field "${key}"`);
    }
  }
  return value as Record<string, unknown>;
}

function nonemptyText(value: unknown, at: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${at} must be nonempty text`);
  return value;
}

function integer(value: unknown, at: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${at} must be an integer from ${min} to ${max}`);
  }
  return value;
}

function parseMeter(value: unknown): Song["timeSignature"] {
  if (!Array.isArray(value) || value.length !== 2) throw new Error("timeSignature must be [numerator, denominator]");
  const numerator = integer(value[0], "timeSignature numerator", 1);
  const denominator = integer(value[1], "timeSignature denominator", 1, 16);
  if (![1, 2, 4, 8, 16].includes(denominator)) {
    throw new Error("timeSignature denominator must be one of 1, 2, 4, 8, 16");
  }
  return [numerator, denominator];
}

function parseHits(value: unknown, length: number, at: string): Hit[] {
  if (!Array.isArray(value)) throw new Error(`${at} must be an array of hits`);
  let previous = -1;
  return value.map((hit: unknown, index) => {
    const position = `${at}[${index}]`;
    if (!Array.isArray(hit) || hit.length !== 3) throw new Error(`${position} must be [tick, instrument, velocity]`);
    const tick = integer(hit[0], `${position} tick`, 0, length - 1);
    if (tick < previous) throw new Error(`${position} tick is out of order`);
    previous = tick;
    const instrument = instruments.find(instrument => instrument === hit[1]);
    if (!instrument) throw new Error(`${position} instrument must be one of ${instruments.join(", ")}`);
    const velocity = integer(hit[2], `${position} velocity`, 1, 127);
    return { tick, instrument, velocity };
  });
}

function parseCues(value: unknown, bars: number): Song["cues"] {
  if (value === undefined) return;
  const cues: Record<number, MeasureCue> = {};
  for (const [key, entry] of Object.entries(fields(value, "cues"))) {
    const at = `cues.${key}`;
    if (!/^[1-9][0-9]*$/.test(key)) throw new Error(`${at} must use a one-based bar number`);
    const bar = integer(Number(key), `${at} bar`, 1, bars);
    const { section, fill } = fields(entry, at, ["section", "fill"]);
    if (section === undefined && fill === undefined) throw new Error(`${at} requires a section or fill`);
    const label = fill === undefined ? undefined : nonemptyText(fill, `${at}.fill`);
    if (section === undefined) {
      cues[bar - 1] = { fill: label };
      continue;
    }
    const sectionFields = fields(section, `${at}.section`, ["id", "name", "bars"]);
    const name = nonemptyText(sectionFields.name, `${at}.section.name`);
    const count = integer(sectionFields.bars, `${at}.section.bars`, 1, bars - bar + 1);
    const id = sectionFields.id === undefined ? undefined : nonemptyText(sectionFields.id, `${at}.section.id`);
    cues[bar - 1] = { section: { id, name, bars: count }, fill: label };
  }
  return cues;
}

export function parseSong(value: unknown): Song {
  const data = fields(value, "song", ["version", "id", "title", "artist", "bpm", "ppqn", "timeSignature", "patterns", "bars", "cues"]);
  if (data.version !== 1) throw new Error("Unsupported song version, expected 1");
  const id = nonemptyText(data.id, "id");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error("id must be a lowercase URL slug");
  const title = nonemptyText(data.title, "title");
  const artist = data.artist === undefined ? undefined : nonemptyText(data.artist, "artist");
  const bpm = integer(data.bpm, "bpm", 30, 240);
  const ppqn = integer(data.ppqn, "ppqn", 1);
  const timeSignature = parseMeter(data.timeSignature);
  const length = measureTicks(ppqn, timeSignature);
  if (!Array.isArray(data.bars) || !data.bars.length) throw new Error("bars must be a nonempty array");
  const bars = data.bars.length;
  if (!Number.isSafeInteger(length * bars)) throw new Error("Song length must be a positive safe integer");

  const patterns = new Map<string, Hit[]>();
  if (data.patterns !== undefined) {
    for (const [name, hits] of Object.entries(fields(data.patterns, "patterns"))) {
      nonemptyText(name, "pattern name");
      patterns.set(name, parseHits(hits, length, `patterns.${name}`));
    }
  }

  const hits = data.bars.flatMap((bar: unknown, index) => {
    const at = `bars[${index + 1}]`;
    const localHits = typeof bar === "string" ? patterns.get(bar) : parseHits(bar, length, at);
    if (!localHits) throw new Error(`${at} references unknown pattern "${bar}"`);
    return localHits.map(hit => ({ ...hit, tick: index * length + hit.tick }));
  });

  return validateSong({ id, title, artist, bpm, ppqn, timeSignature, bars, hits, cues: parseCues(data.cues, bars) });
}
