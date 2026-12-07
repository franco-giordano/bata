import type { Instrument } from "./song";

export const freePpqn = 1680;
export const freeBarTicks = 4 * freePpqn;
export const noteValues = [1, 2, 4, 8, 16, 32, 64] as const;
export type NoteValue = (typeof noteValues)[number];
export type ScoreTick = number | { readonly numerator: number; readonly denominator: number };

export type Reading = { kind: "auto" } |
  { kind: "straight"; value: NoteValue } |
  { kind: "tuplet"; count: number; value: NoteValue };

export const automatic: Reading = { kind: "auto" };

export interface WrittenStrike {
  readonly velocity: number;
  readonly strikeId?: number;
}

export interface RhythmSlot {
  readonly tick: ScoreTick;
  readonly strikes: readonly WrittenStrike[];
}

export interface TupletRatio {
  readonly count: number;
  readonly occupied: number;
}

export interface RhythmGroup {
  readonly start: number;
  readonly span: number;
  readonly value: NoteValue;
  readonly ratio?: TupletRatio;
  readonly slots: readonly RhythmSlot[];
}

export type WrittenVoices = Record<Instrument, readonly RhythmGroup[]>;

export interface TimedStrike extends WrittenStrike {
  readonly tick: number;
}

export function tickNumber(tick: ScoreTick) {
  return typeof tick === "number" ? tick : tick.numerator / tick.denominator;
}

function scoreTick(numerator: number, denominator: number): ScoreTick {
  if (numerator % denominator === 0) return numerator / denominator;
  let a = numerator;
  let b = denominator;
  while (b !== 0) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

// Ratios such as 4:2 and 8:4 duplicate ordinary written subdivisions.
export const tupletRatios = Array.from({ length: 13 }, (_, index): TupletRatio => {
  const count = index + 3;
  return { count, occupied: 2 ** Math.floor(Math.log2(count - 1)) };
}).filter(({ count, occupied }) => count !== 2 * occupied);

export function tupletValues(count: number) {
  const occupied = tupletRatios.find(ratio => ratio.count === count)?.occupied ?? Infinity;
  return noteValues.filter(value => value >= occupied);
}

function gridTick(start: number, span: number, count: number, slot: number) {
  return scoreTick(start * count + span * slot, count);
}

function nearestSlot(tick: number, start: number, spacing: number, count: number) {
  return Math.min(count - 1, Math.max(0, Math.round((tick - start) / spacing)));
}

function writeGroup(start: number, span: number, slots: readonly (readonly WrittenStrike[])[], ratio?: TupletRatio): RhythmGroup {
  return {
    start, span, ratio, value: (freeBarTicks / span * (ratio?.occupied ?? 1)) as NoteValue,
    slots: slots.map((strikes, index) => ({ tick: gridTick(start, span, slots.length, index), strikes })),
  };
}

function writeStraight(start: number, span: number, slots: readonly WrittenStrike[][]): RhythmGroup[] {
  if (!slots.some((hits, index) => index > 0 && hits.length)) return [writeGroup(start, span, [slots[0]])];

  const half = slots.length / 2;
  return [
    ...writeStraight(start, span / 2, slots.slice(0, half)),
    ...writeStraight(start + span / 2, span / 2, slots.slice(half)),
  ];
}

interface Fit {
  cost: number;
  groups: RhythmGroup[];
}

const shortestStraight = freeBarTicks / 64;
const subdivisionCost = .10;

export function splitAtBoundary(strikes: readonly { tick: number }[], boundary: number) {
  let firstRight = strikes.findIndex(({ tick }) => tick >= boundary);
  if (firstRight < 0) firstRight = strikes.length;
  // Steadier, wider spacing gives an anticipated beat more room. A nearby
  // attack limits that room so the last notes of a fast figure stay in place.
  while (firstRight > 0) {
    const index = firstRight - 1;
    const tick = strikes[index].tick;
    const previousGap = tick - (strikes[index - 1]?.tick ?? -Infinity);
    const nextGap = (strikes[firstRight]?.tick ?? Infinity) - tick;
    const spacing = Math.min(previousGap, nextGap);
    const tolerance = Math.max(shortestStraight / 5,
      Math.min(freePpqn / 8, Number.isFinite(spacing) ? spacing * .24 : 0));
    if (boundary - tick > tolerance) break;
    firstRight--;
  }
  return firstRight;
}

function fitGrid(strikes: readonly TimedStrike[], start: number, span: number, count: number) {
  const spacing = span / count;
  const slots: WrittenStrike[][] = Array.from({ length: count }, () => []);
  const errors = strikes.map(({ tick, velocity, strikeId }) => {
    const index = nearestSlot(tick, start, spacing, count);
    slots[index].push({ velocity, strikeId });
    return tick - start - index * spacing;
  });
  const filled = slots.filter(slot => slot.length).length;
  const tolerance = Math.min(freePpqn / 8, spacing * .22);
  const timingCost = (offset: number) => errors.reduce((sum, error) => {
    const distance = Math.abs(error - offset) / tolerance;
    return sum + .32 * (distance <= 1 ? distance ** 2 : 2 * distance - 1);
  }, 0);

  let cost = timingCost(0);
  if (filled >= 3) {
    const phaseLimit = Math.min(freePpqn / 8, spacing * .23);
    const ordered = [...errors].sort((a, b) => a - b);
    const middle = Math.floor(ordered.length / 2);
    const phase = (ordered[middle] + ordered[Math.floor((ordered.length - 1) / 2)]) / 2;
    // A small shared lead or lag is part of the performance. The written
    // slots stay on the grid, and a larger offset still has to fit its rhythm.
    if (Math.abs(phase) <= phaseLimit) {
      cost = Math.min(cost, timingCost(phase) + .25 * (phase / phaseLimit) ** 2);
    }
  }
  return { cost: cost + (strikes.length - filled) * .85, slots, filled };
}

function automaticFit(strikes: readonly TimedStrike[], start: number, span: number, live: boolean): Fit {
  let best: Fit = { cost: Infinity, groups: [] };
  for (let count = 1; count <= span / shortestStraight; count *= 2) {
    const { cost, slots } = fitGrid(strikes, start, span, count);
    const groups = writeStraight(start, span, slots);
    const total = cost + subdivisionCost * (groups.length - 1);
    if (total < best.cost) best = { cost: total, groups };
    if (!strikes.length) return best;
  }
  if (span <= shortestStraight) return best;

  const half = span / 2;
  const middle = start + half;
  const firstRight = splitAtBoundary(strikes, middle);
  const a = automaticFit(strikes.slice(0, firstRight), start, half, live);
  const b = automaticFit(strikes.slice(firstRight), middle, half, live);
  const splitCost = a.cost + b.cost + subdivisionCost;
  if (splitCost < best.cost) best = { cost: splitCost, groups: [...a.groups, ...b.groups] };

  for (const ratio of tupletRatios) {
    if (span < shortestStraight * ratio.occupied || strikes.length < 2) break;
    const { cost, slots, filled } = fitGrid(strikes, start, span, ratio.count);
    if (filled < Math.ceil(ratio.count / 2)) continue;
    const total = cost + (live ? .31 : .26) + .11 * (ratio.count - 3) + .16 * (ratio.count - filled);
    if (total < best.cost) best = { cost: total, groups: [writeGroup(start, span, slots, ratio)] };
  }
  return best;
}

function manualFit(strikes: readonly TimedStrike[], reading: Exclude<Reading, { kind: "auto" }>) {
  const ratio = reading.kind === "tuplet" ? tupletRatios.find(ratio => ratio.count === reading.count) : undefined;
  const count = ratio?.count ?? 1;
  const span = freeBarTicks / reading.value * (ratio?.occupied ?? 1);
  const spacing = span / count;
  const groupCount = freeBarTicks / span;
  const slots: WrittenStrike[][] = Array.from({ length: groupCount * count }, () => []);
  for (const { tick, velocity, strikeId } of strikes) {
    slots[nearestSlot(tick, 0, spacing, slots.length)].push({ velocity, strikeId });
  }
  return Array.from({ length: groupCount }, (_, index) =>
    writeGroup(index * span, span, slots.slice(index * count, (index + 1) * count), ratio));
}

export function interpretVoice(strikes: readonly TimedStrike[], reading: Reading, live = false): readonly RhythmGroup[] {
  if (reading.kind === "auto") {
    return automaticFit([...strikes].sort((a, b) => a.tick - b.tick), 0, freeBarTicks, live).groups;
  }
  return manualFit(strikes, reading);
}

export function editGrid(groups: readonly RhythmGroup[], reading: Reading): ScoreTick[] {
  return groups.flatMap(({ start, span, ratio, slots }) => {
    if (ratio || reading.kind !== "auto") return slots.map(({ tick }) => tick);
    const count = Math.max(1, span / (freeBarTicks / 16));
    return Array.from({ length: count }, (_, index) => gridTick(start, span, count, index));
  });
}

export function setSlot(groups: readonly RhythmGroup[], tick: ScoreTick, strikes: readonly WrittenStrike[]): RhythmGroup[] {
  const position = tickNumber(tick);
  return groups.flatMap(current => {
    const { start, span, slots } = current;
    if (position < start || position >= start + span) return current;
    if (slots.some(slot => tickNumber(slot.tick) === position)) {
      return { ...current, slots: slots.map(slot => tickNumber(slot.tick) === position ? { tick, strikes } : slot) };
    }
    // An edit inside a straight note or rest splits it at written subdivisions.
    const half = span / 2;
    const first = writeGroup(start, half, [slots[0].strikes]);
    return setSlot([first, writeGroup(start + half, half, [[]])], tick, strikes);
  });
}
