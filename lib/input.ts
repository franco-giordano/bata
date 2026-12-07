export interface Control {
  readonly profile: string;
  readonly id: string;
}

export interface InputHit {
  readonly control: Control;
  readonly velocity: number;
  /** Onset in performance.now() milliseconds. */
  readonly onset: number;
}

export type InputStatus = "unavailable" | "disconnected" | "connecting" |
  "connected" | "disconnecting" | "lost" | "error";

export interface PadInput {
  readonly profile: string;
  readonly status: InputStatus;
  readonly deliveryAllowanceMs: number;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(listener: { hit(hit: InputHit): void; status(status: InputStatus): void }): () => void;
}

/** A MIDI channel is zero-based in a Note On status byte. */
export const midiControl = (deviceId: string, channel: number, note: number): Control =>
  ({ profile: "midi", id: JSON.stringify([deviceId, channel, note]) });

export const controlKey = ({ profile, id }: Control) => JSON.stringify([profile, id]);

// The scorer takes a time watermark after delivery and calibration allowances.
export function inputWatermark(now: number, allowance: number, correction: number) {
  return now - allowance - Math.max(0, correction);
}

export function controlFromKey(key: string): Control | undefined {
  try {
    const parts: unknown = JSON.parse(key);
    if (Array.isArray(parts) && parts.length === 2 && parts.every(part => typeof part === "string")) {
      return { profile: parts[0], id: parts[1] };
    }
  } catch {
    return;
  }
}
