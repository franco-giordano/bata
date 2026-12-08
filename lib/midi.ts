import { MIDI_PROFILE, midiControl, midiControlParts, type Control, type InputHit, type InputStatus, type PadInput } from "./input";

type Port = { input: MIDIInput; status: "opening" | "open" | "failed" };

export class MidiInput implements PadInput {
  readonly profile = MIDI_PROFILE;
  // Allow browser delivery to catch up with the MIDI receive timestamp before closing scoring windows.
  readonly deliveryAllowanceMs = 50;
  private current: InputStatus;
  private access?: MIDIAccess;
  private session = 0;
  private connectedOnce = false;
  private readonly ports = new Map<string, Port>();
  private readonly listeners = new Set<Parameters<PadInput["subscribe"]>[0]>();

  constructor(private readonly requestAccess?: Navigator["requestMIDIAccess"]) {
    this.current = requestAccess ? "disconnected" : "unavailable";
  }

  get status() { return this.current; }
  get enabled() { return this.access !== undefined; }
  get devices() {
    return [...this.ports.values()].filter(port => port.status === "open").map(({ input }) => ({
      id: input.id, name: input.name || input.manufacturer || "Entrada MIDI",
    }));
  }

  hasControl(control: Control) {
    const parts = midiControlParts(control);
    return parts !== undefined && this.ports.get(parts.deviceId)?.status === "open";
  }

  subscribe(listener: Parameters<PadInput["subscribe"]>[0]) {
    this.listeners.add(listener);
    listener.status(this.current);
    return () => { this.listeners.delete(listener); };
  }

  async connect() {
    if (!this.requestAccess || this.enabled || this.current === "connecting" || this.current === "disconnecting") return;
    const session = ++this.session;
    this.setStatus("connecting");
    try {
      const access = await this.requestAccess({ sysex: false });
      if (session !== this.session) return;
      this.access = access;
      access.addEventListener("statechange", this.syncPorts);
      this.syncPorts();
    } catch (error) {
      if (session === this.session) {
        this.setStatus(error instanceof DOMException &&
          (error.name === "NotAllowedError" || error.name === "SecurityError") ? "denied" : "error");
      }
    }
  }

  async disconnect() {
    if (!this.enabled && this.current !== "connecting") return;
    this.session++;
    this.access?.removeEventListener("statechange", this.syncPorts);
    this.access = undefined;
    const ports = [...this.ports.values()];
    this.ports.clear();
    this.connectedOnce = false;
    this.setStatus("disconnecting");
    await Promise.allSettled(ports.map(({ input }) => this.closePort(input)));
    this.setStatus("disconnected");
  }

  private readonly syncPorts = () => {
    const available = new Map<string, MIDIInput>();
    this.access?.inputs.forEach(input => {
      if (input.state === "connected") available.set(input.id, input);
    });
    let changed = false;
    for (const [id, port] of this.ports) {
      if (available.get(id) === port.input) continue;
      this.ports.delete(id);
      void this.closePort(port.input).catch(() => {});
      changed = true;
    }
    for (const [id, input] of available) {
      if (this.ports.has(id)) continue;
      const port: Port = { input, status: "opening" };
      this.ports.set(id, port);
      void this.openPort(port);
      changed = true;
    }
    if (changed || !this.ports.size) this.updateStatus();
  };

  private async openPort(port: Port) {
    const { input } = port;
    try {
      await input.open();
      if (this.ports.get(input.id) !== port || input.state !== "connected") return;
      input.onmidimessage = event => {
        if (input.state === "connected") this.receive(input.id, event);
      };
      port.status = "open";
    } catch {
      if (this.ports.get(input.id) !== port) return;
      port.status = "failed";
    }
    this.updateStatus();
  }

  private closePort(input: MIDIInput) {
    input.onmidimessage = null;
    return input.close();
  }

  private updateStatus() {
    const ports = [...this.ports.values()];
    if (ports.some(port => port.status === "open")) {
      this.connectedOnce = true;
      this.setStatus("connected");
    } else if (ports.some(port => port.status === "opening")) {
      this.setStatus("connecting");
    } else if (ports.length) {
      this.setStatus("error");
    } else {
      this.setStatus(this.connectedOnce ? "lost" : "waiting");
    }
  }

  private setStatus(status: InputStatus) {
    this.current = status;
    for (const listener of this.listeners) listener.status(status);
  }

  private receive(deviceId: string, { data, timeStamp }: MIDIMessageEvent) {
    if (data?.length !== 3) return;
    const [status, note, velocity] = data;
    if ((status & 0xf0) !== 0x90 || note > 127 || velocity === 0 || velocity > 127) return;
    const hit: InputHit = { control: midiControl(deviceId, status & 0x0f, note), velocity, onset: timeStamp };
    for (const listener of this.listeners) listener.hit(hit);
  }
}

export function browserInput() {
  return new MidiInput(navigator.requestMIDIAccess?.bind(navigator));
}
