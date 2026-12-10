import { controlFromKey, controlKey, inputWatermark, type InputHit } from "../devices/input";
import type { PadSession } from "../devices/pad-session";
import { Scorer, type SongPosition, type Target } from "./scoring";
import { instruments, type Instrument } from "../music/song";

export interface PracticeClock {
  audioTime(performanceMs: number): number;
  scoringPositionAt(time: number): SongPosition | undefined;
  readonly scoringCutoff?: number;
  readonly targets: readonly Target[];
}

export class PadPractice {
  scorer = new Scorer();
  private captureClosed = false;
  private eligibleSince = new Map<Instrument, number>();
  private unsubscribe: () => void;
  onFreeHit?: (position: SongPosition, instrument: Instrument, hit: InputHit) => void;

  constructor(
    private readonly session: PadSession,
    private readonly clock: PracticeClock,
    private readonly changed: () => void,
    private readonly now = () => performance.now(),
  ) {
    this.unsubscribe = session.subscribe({
      change: () => {
        this.updateEligibility();
        this.changed();
      },
      hit: hit => this.receive(hit),
    });
    this.updateEligibility();
  }

  get canScore() { return this.eligibleSince.size > 0; }

  reset() {
    this.scorer = new Scorer();
    this.captureClosed = false;
  }

  readyToReview(now: number) {
    return this.clock.scoringCutoff !== undefined && this.watermark(now) >= this.clock.scoringCutoff;
  }

  closeTake(completed: boolean) {
    this.captureClosed = true;
    if (completed) this.scorer.advance(Infinity);
    this.scorer.discard(() => true);
    return this.scorer.take();
  }

  dispose() {
    this.unsubscribe();
  }

  advance(now: number) {
    if (this.session.input.status !== "connected" || this.captureClosed || this.onFreeHit) return;
    this.syncTargets();
    this.scorer.advance(Math.min(this.watermark(now), this.clock.scoringCutoff ?? Infinity));
  }

  private watermark(now: number) {
    return this.clock.audioTime(inputWatermark(now, this.session.input.deliveryAllowanceMs, this.session.correction));
  }

  private updateEligibility() {
    const { input, assignments } = this.session;
    const available = input.status === "connected" ? new Set(Object.entries(assignments)
      .flatMap(([key, instrument]) => {
        const control = controlFromKey(key);
        return control && input.hasControl(control) ? [instrument] : [];
      })) : new Set<Instrument>();
    for (const instrument of instruments) {
      if (!available.has(instrument)) this.eligibleSince.delete(instrument);
      else if (!this.eligibleSince.has(instrument)) {
        this.eligibleSince.set(instrument, this.clock.audioTime(this.now()));
      }
    }
    this.scorer.discard(target => !available.has(target.instrument));
  }

  private syncTargets() {
    for (const target of this.clock.targets) {
      const since = this.eligibleSince.get(target.instrument);
      if (since !== undefined && target.time >= since) this.scorer.add(target);
    }
  }

  private receive(hit: InputHit) {
    if (this.captureClosed) return;
    const instrument = this.session.assignments[controlKey(hit.control)];
    if (!instrument) return;
    const onset = hit.onset - this.session.correction;
    const time = this.clock.audioTime(onset);
    const position = this.clock.scoringPositionAt(time);
    if (!position) return;
    if (this.onFreeHit) {
      this.onFreeHit(position, instrument, { ...hit, onset });
    } else {
      this.syncTargets();
      this.scorer.strike(instrument, time, { ...position, velocity: hit.velocity });
    }
    this.changed();
  }
}
