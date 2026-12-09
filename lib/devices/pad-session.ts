import { controlKey, type InputHit, type PadInput } from "./input";
import { instruments, type Instrument } from "../music/song";

export type Assignments = Record<string, Instrument>;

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

type Listener = {
  change(): void;
  hit?(hit: InputHit): void;
  activity?(): void;
};

export class PadSession<Input extends PadInput = PadInput> {
  learning?: Instrument;
  lastHit?: InputHit;
  private onCalibrationHit?: (hit: InputHit) => void;
  private readonly listeners = new Set<Listener>();
  private readonly unsubscribe: () => void;

  constructor(
    readonly input: Input,
    public assignments: Assignments,
    public correction: number,
    private readonly saveAssignments: (assignments: Assignments) => void = () => {},
    private readonly saveCorrection: (correction: number) => void = () => {},
  ) {
    this.unsubscribe = input.subscribe({
      status: status => {
        if (status !== "connected") this.learning = undefined;
        if (this.lastHit && (status !== "connected" || !input.hasControl(this.lastHit.control))) this.lastHit = undefined;
        this.changed();
      },
      hit: hit => this.receive(hit),
    });
  }

  get calibrating() { return this.onCalibrationHit !== undefined; }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  setLearning(instrument?: Instrument) {
    if (this.learning === instrument) return;
    this.learning = instrument;
    this.changed();
  }

  setCorrection(value: number) {
    if (!isCorrection(value)) return;
    this.correction = value;
    this.saveCorrection(value);
    this.changed();
  }

  setCalibration(onHit?: (hit: InputHit) => void) {
    this.onCalibrationHit = onHit;
    this.changed();
  }

  dispose() {
    this.unsubscribe();
    void this.input.disconnect();
  }

  private changed() {
    for (const listener of this.listeners) listener.change();
  }

  private receive(hit: InputHit) {
    if (this.input.status !== "connected" || !this.input.hasControl(hit.control)) return;
    this.lastHit = hit;
    if (this.onCalibrationHit) {
      this.onCalibrationHit(hit);
    } else if (this.learning) {
      this.assignments = { ...this.assignments, [controlKey(hit.control)]: this.learning };
      this.learning = undefined;
      this.saveAssignments(this.assignments);
      this.changed();
    } else {
      for (const listener of this.listeners) listener.hit?.(hit);
    }
    for (const listener of this.listeners) listener.activity?.();
  }
}
