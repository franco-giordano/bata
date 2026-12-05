import type { InputHit, InputStatus, PadInput } from "./input";

interface SerialPort {
  readable: ReadableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

export interface Serial {
  requestPort(): Promise<SerialPort>;
}

interface PadTiming {
  readonly peakWindowMs: number;
  readonly minHitIntervalMs: number;
}

export const ARDUINO_PROFILE = "arduino";
const defaultTiming: PadTiming = { peakWindowMs: 15, minHitIntervalMs: 95 };

function parseTiming(line: string): PadTiming | undefined {
  const match = /^BATA,(\d{1,3}),(\d{1,3})$/.exec(line);
  if (!match) return;
  const peakWindowMs = Number(match[1]);
  const minHitIntervalMs = Number(match[2]);
  if (peakWindowMs > 0 && minHitIntervalMs >= peakWindowMs) return { peakWindowMs, minHitIntervalMs };
}

export function parsePadPacket(line: string, timing = defaultTiming) {
  const csv = /^(\d+),(\d+),(\d+)$/.exec(line.trim());
  const legacy = /^GOLPE \| intensidad: (\d+)\/1023 \| tiempo: (\d+) ms$/.exec(line.trim());
  const fields = csv ? csv.slice(1) : legacy ? ["1", ...legacy.slice(1)] : null;
  if (!fields) return null;
  const [id, rawPeak, rawStamp] = fields;
  const peak = Number(rawPeak);
  const stamp = Number(rawStamp);
  if (!Number.isSafeInteger(Number(id)) || peak > 1023 || stamp > 0xffffffff) return null;
  // Legacy firmware timestamps the end of the peak window. CSV timestamps onset.
  return { id, peak, onset: csv ? stamp : (stamp - timing.peakWindowMs) >>> 0 };
}

export class SerialDecoder {
  private readonly decoder = new TextDecoder();
  private line = "";
  private overflow = false;
  private timing = defaultTiming;
  private lastOnset = -1;
  private offsets: { received: number; offset: number }[] = [];

  get deliveryAllowanceMs() { return this.timing.peakWindowMs + 55; }

  push(chunk: Uint8Array, received: number, emit: (hit: InputHit) => void) {
    for (const char of this.decoder.decode(chunk, { stream: true })) {
      if (char === "\n") {
        if (!this.overflow) this.readLine(this.line.trim(), received, emit);
        this.line = "";
        this.overflow = false;
      } else if (this.line.length < 128) {
        this.line += char;
      } else {
        this.overflow = true;
      }
    }
  }

  private readLine(line: string, received: number, emit: (hit: InputHit) => void) {
    const timing = parseTiming(line);
    if (timing) {
      if (this.timing.peakWindowMs !== timing.peakWindowMs) this.offsets = [];
      this.timing = timing;
      return;
    }
    const packet = parsePadPacket(line, this.timing);
    if (!packet) return;
    // Recent fast deliveries bound USB jitter. Reset after a device-clock rollover.
    if (packet.onset < this.lastOnset) this.offsets = [];
    this.lastOnset = packet.onset;
    this.offsets = this.offsets.filter(sample => received - sample.received < 3000);
    this.offsets.push({ received, offset: received - this.timing.peakWindowMs - packet.onset });
    emit({
      control: { profile: ARDUINO_PROFILE, id: packet.id },
      velocity: 1 + Math.round(packet.peak * 126 / 1023),
      onset: packet.onset + Math.min(...this.offsets.map(sample => sample.offset)),
    });
  }
}

export class SerialInput implements PadInput {
  readonly profile = ARDUINO_PROFILE;
  private decoder = new SerialDecoder();
  private current: InputStatus;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private opening?: Promise<void>;
  private reading?: Promise<void>;
  private listeners = new Set<Parameters<PadInput["subscribe"]>[0]>();

  constructor(private readonly serial?: Serial, private readonly now = () => performance.now()) {
    this.current = serial ? "disconnected" : "unavailable";
  }

  get status() { return this.current; }
  get deliveryAllowanceMs() { return this.decoder.deliveryAllowanceMs; }

  subscribe(listener: Parameters<PadInput["subscribe"]>[0]) {
    this.listeners.add(listener);
    listener.status(this.current);
    return () => { this.listeners.delete(listener); };
  }

  async connect() {
    if (!this.serial || this.opening || this.reading) return;
    this.setStatus("connecting");
    this.opening = this.open(this.serial);
    try { await this.opening; }
    finally { this.opening = undefined; }
  }

  async disconnect() {
    if (!this.opening && !this.reading) return;
    this.setStatus("disconnecting");
    await this.opening;
    await this.reader?.cancel().catch(() => {});
    await this.reading;
  }

  private setStatus(status: InputStatus) {
    this.current = status;
    for (const listener of this.listeners) listener.status(status);
  }

  private async open(serial: Serial) {
    try {
      const port = await serial.requestPort();
      if (this.current === "disconnecting") {
        this.setStatus("disconnected");
        return;
      }
      await port.open({ baudRate: 115200 });
      try {
        this.reader = port.readable?.getReader();
        if (!this.reader) throw new Error("No serial stream");
      } catch (error) {
        await port.close().catch(() => {});
        throw error;
      }
      this.reading = this.read(port, this.reader);
      if (this.status !== "disconnecting") this.setStatus("connected");
    } catch (error) {
      const canceled = this.current === "disconnecting" ||
        (error instanceof DOMException && error.name === "NotFoundError");
      this.setStatus(canceled ? "disconnected" : "error");
    }
  }

  private async read(port: SerialPort, reader: ReadableStreamDefaultReader<Uint8Array>) {
    this.decoder = new SerialDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (this.current !== "connected") continue;
        this.decoder.push(value, this.now(), hit => {
          for (const listener of this.listeners) listener.hit(hit);
        });
      }
    } catch {
      // Unplugging the Arduino may reject the read.
    } finally {
      reader.releaseLock();
      await port.close().catch(() => {});
      this.reader = undefined;
      this.reading = undefined;
      this.setStatus(this.current === "disconnecting" ? "disconnected" : "lost");
    }
  }
}

export function browserInput() {
  return new SerialInput((navigator as Navigator & { serial?: Serial }).serial);
}
