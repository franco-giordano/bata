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
  "waiting" | "connected" | "disconnecting" | "lost" | "denied" | "error";

export interface PadInput {
  readonly profile: string;
  readonly status: InputStatus;
  readonly deliveryAllowanceMs: number;
  hasControl(control: Control): boolean;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(listener: { hit(hit: InputHit): void; status(status: InputStatus): void }): () => void;
}

export const MIDI_PROFILE = "midi";

/** A MIDI channel is zero-based in a Note On status byte. */
export const midiControl = (deviceId: string, channel: number, note: number): Control =>
  ({ profile: MIDI_PROFILE, id: JSON.stringify([deviceId, channel, note]) });

export function midiControlParts(control: Control) {
  if (control.profile !== MIDI_PROFILE) return;
  try {
    const parts: unknown = JSON.parse(control.id);
    if (!Array.isArray(parts) || parts.length !== 3) return;
    const [deviceId, channel, note]: unknown[] = parts;
    if (typeof deviceId === "string" && typeof channel === "number" && Number.isInteger(channel) &&
        channel >= 0 && channel < 16 && typeof note === "number" && Number.isInteger(note) && note >= 0 && note < 128) {
      return { deviceId, channel, note };
    }
  } catch {
    return;
  }
}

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
