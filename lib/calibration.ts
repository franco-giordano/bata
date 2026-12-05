import { maxCorrectionMs } from "./pad-practice";

export const calibrationBpm = 80;
export const calibrationBeatMs = 60_000 / calibrationBpm;
const minimumBeats = 8;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

export class Calibration {
  private offsets = new Map<number, number>();
  private lastBeat = -1;

  strike(elapsed: number) {
    const beat = Math.round(elapsed / calibrationBeatMs);
    const offset = elapsed - beat * calibrationBeatMs;
    if (beat < 0 || Math.abs(offset) > maxCorrectionMs) return;
    if (Math.abs(offset) < Math.abs(this.offsets.get(beat) ?? Infinity)) this.offsets.set(beat, offset);
    this.lastBeat = Math.max(this.lastBeat, beat);
  }

  get count() { return this.offsets.size; }

  complete(elapsed: number, deliveryAllowanceMs: number) {
    const idle = (this.lastBeat + 2) * calibrationBeatMs + maxCorrectionMs + deliveryAllowanceMs;
    return elapsed >= Math.max(minimumBeats * calibrationBeatMs, idle);
  }

  get result() {
    if (this.count < 6) return;
    const offsets = [...this.offsets.values()];
    const center = median(offsets);
    return {
      correction: Math.round(center),
      variation: Math.round(median(offsets.map(offset => Math.abs(offset - center)))),
    };
  }
}
