import { controlFromKey, controlKey, inputWatermark, type InputHit, type InputStatus, type PadInput } from "./input";
import { Scorer, type SongPosition, type Target } from "./scoring";
import { instruments, type Instrument } from "./song";

export type Assignments = Record<string, Instrument>;

export interface PracticeClock {
  audioTime(performanceMs: number): number;
  scoringPositionAt(time: number): SongPosition | undefined;
  readonly scoringCutoff?: number;
  readonly targets: readonly Target[];
}

export const assignmentStorageKey = "bata2.pad.assignments";
export const correctionStorageKey = "bata2.pad.corrections";

export function readSettings<T>(storage: Pick<Storage, "getItem">, key: string, valid: (value: unknown) => value is T) {
  try {
    const data: unknown = JSON.parse(storage.getItem(key) ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([, value]) => valid(value))) as Record<string, T>;
  } catch {
    return {};
  }
}

export const isInstrument = (value: unknown): value is Instrument =>
  instruments.includes(value as Instrument);

export const maxCorrectionMs = 200;
export const isCorrection = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= maxCorrectionMs;

export class PadPractice {
  scorer = new Scorer();
  learning?: Instrument;
  correction = 0;
  lastHit?: InputHit;
  status: InputStatus;
  private captureClosed = false;
  private eligibleSince = new Map<Instrument, number>();
  private unsubscribe: () => void;
  onCalibrationHit?: (hit: InputHit) => void;
  onFreeHit?: (position: SongPosition, instrument: Instrument, hit: InputHit) => void;

  constructor(
    readonly input: PadInput,
    private readonly clock: PracticeClock,
    public assignments: Assignments,
    private readonly changed: () => void,
    private readonly save: (assignments: Assignments) => void,
    private readonly now = () => performance.now(),
  ) {
    this.status = input.status;
    this.unsubscribe = input.subscribe({
      status: status => {
        this.status = status;
        if (status !== "connected") {
          this.learning = undefined;
          this.lastHit = undefined;
        }
        this.updateEligibility();
        this.changed();
      },
      hit: hit => this.receive(hit),
    });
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
    void this.input.disconnect();
  }

  advance(now: number) {
    if (this.status !== "connected" || this.captureClosed || this.onFreeHit) return;
    this.syncTargets();
    this.scorer.advance(Math.min(this.watermark(now), this.clock.scoringCutoff ?? Infinity));
  }

  private watermark(now: number) {
    return this.clock.audioTime(inputWatermark(now, this.input.deliveryAllowanceMs, this.correction));
  }

  private updateEligibility() {
    const available = this.status === "connected" ? new Set(Object.entries(this.assignments)
      .filter(([key]) => controlFromKey(key)?.profile === this.input.profile)
      .map(([, instrument]) => instrument)) : new Set<Instrument>();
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
    if (this.status !== "connected" || hit.control.profile !== this.input.profile) return;
    this.lastHit = hit;
    const key = controlKey(hit.control);
    if (this.onCalibrationHit) {
      this.onCalibrationHit(hit);
    } else if (this.learning) {
      this.assignments = { ...this.assignments, [key]: this.learning };
      this.learning = undefined;
      this.updateEligibility();
      this.save(this.assignments);
    } else if (!this.captureClosed) {
      const instrument = this.assignments[key];
      const onset = hit.onset - this.correction;
      const time = this.clock.audioTime(onset);
      const position = this.clock.scoringPositionAt(time);
      if (instrument && position) {
        if (this.onFreeHit) {
          this.onFreeHit(position, instrument, { ...hit, onset });
        } else {
          this.syncTargets();
          this.scorer.strike(instrument, time, { ...position, velocity: hit.velocity });
        }
      }
    }
    this.changed();
  }
}
