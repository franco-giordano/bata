import { audioTime, scheduleClick } from "../audio/audio";
import { maxCorrectionMs } from "./pad-session";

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

export class CalibrationAudio {
  private readonly context = new AudioContext({ latencyHint: "interactive" });
  private timer?: ReturnType<typeof setInterval>;
  private disposed = false;

  async play() {
    const context = this.context;
    await context.resume();
    if (this.disposed) return;
    const start = context.currentTime + .12;
    const bus = context.createDynamicsCompressor();
    bus.connect(context.destination);
    const interval = calibrationBeatMs / 1000;
    let beat = 0;
    const schedule = () => {
      while (start + beat * interval <= context.currentTime + .12) {
        const time = start + beat * interval;
        if (time >= context.currentTime - .01) scheduleClick(bus, time, beat % 4 === 0);
        beat++;
      }
    };
    this.timer = setInterval(schedule, 25);
    schedule();
    return start;
  }

  time(performanceMs: number) {
    return audioTime(this.context, performanceMs);
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    void this.context.close().catch(() => {});
  }
}
