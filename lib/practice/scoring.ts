import type { Instrument } from "../music/song";

export const hitWindow = 0.110;
const onTimeWindow = 0.035;
export type Grade = "onTime" | "early" | "late" | "missed" | "extra";

export interface Target {
  readonly index: number;
  readonly pass: number;
  readonly time: number;
  readonly instrument: Instrument;
}

export interface SongPosition {
  pass: number;
  tick: number;
}

export interface PlayedStrike extends SongPosition {
  velocity: number;
}

export interface Feedback {
  pass: number;
  targetIndex?: number;
  played?: PlayedStrike;
  grade: Grade;
  instrument: Instrument;
  offsetMs?: number;
}

export type Totals = Record<Grade, number>;
export const emptyTotals: Readonly<Totals> = {
  onTime: 0, early: 0, late: 0, missed: 0, extra: 0,
};

export class Scorer {
  private readonly pending = new Map<string, Target>();
  private readonly resolved = new Map<number, Set<number>>();
  private readonly log: Feedback[] = [];
  private readonly byPass = new Map<number, Feedback[]>();
  private readonly results = new Map<number, { totals: Totals; latest: Feedback }>();

  add(target: Target) {
    if (!this.resolved.get(target.pass)?.has(target.index)) {
      this.pending.set(this.key(target), target);
    }
  }

  discard(predicate: (target: Target) => boolean) {
    for (const [key, target] of this.pending) {
      if (predicate(target)) this.pending.delete(key);
    }
  }

  strike(instrument: Instrument, time: number, played: PlayedStrike) {
    let nearest: Target | undefined;
    let distance = hitWindow;
    for (const target of this.pending.values()) {
      if (target.instrument !== instrument) continue;
      const delta = Math.abs(time - target.time);
      if (delta <= distance && (!nearest || delta < distance)) {
        nearest = target;
        distance = delta;
      }
    }
    if (!nearest) return this.record({ pass: played.pass, grade: "extra", instrument, played });

    const offset = time - nearest.time;
    const grade = distance <= onTimeWindow ? "onTime" : offset < 0 ? "early" : "late";
    return this.resolve(nearest, { grade, instrument, played, offsetMs: Math.round(offset * 1000) });
  }

  advance(watermark: number) {
    for (const target of this.pending.values()) {
      if (target.time + hitWindow < watermark) {
        this.resolve(target, { grade: "missed", instrument: target.instrument });
      }
    }
  }

  result(pass: number) { return this.results.get(pass); }

  feedback(pass: number): readonly Feedback[] { return this.byPass.get(pass) ?? []; }

  take(): readonly Feedback[] { return this.log; }

  private key(target: Target) { return `${target.pass}:${target.index}`; }

  private resolve(target: Target, feedback: Omit<Feedback, "pass" | "targetIndex">) {
    this.pending.delete(this.key(target));
    const indices = this.resolved.get(target.pass) ?? new Set<number>();
    indices.add(target.index);
    this.resolved.set(target.pass, indices);
    return this.record({ ...feedback, pass: target.pass, targetIndex: target.index });
  }

  private record(latest: Feedback) {
    const { pass } = latest;
    this.log.push(latest);
    const feedback = this.byPass.get(pass) ?? [];
    feedback.push(latest);
    this.byPass.set(pass, feedback);
    const totals = { ...(this.results.get(pass)?.totals ?? emptyTotals) };
    totals[latest.grade]++;
    const result = { totals, latest };
    this.results.set(pass, result);
    return result;
  }
}
