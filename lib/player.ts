import { calibrationBeatMs } from "./calibration";
import { ticksToSeconds, TransportClock } from "./clock";
import { hitWindow, type SongPosition, type Target } from "./scoring";
import { instruments, measureTicks, songTicks, type Instrument, type Song } from "./song";

const lookahead = 0.4;
const clockEpsilon = 0.0000001;
const trackGain: Record<Instrument, number> = { hihat: .55, snare: .8, kick: .9 };

interface ScheduledClick {
  time: number;
  source: OscillatorNode;
}

interface ScheduledHit extends Target {
  source: AudioBufferSourceNode;
}

export class Player {
  readonly length: number;
  readonly measureLength: number;
  bpm: number;
  loop = true;
  metronome = true;
  running = false;
  private context?: AudioContext;
  private output?: DynamicsCompressorNode;
  private metronomeBus?: GainNode;
  private clicks: ScheduledClick[] = [];
  private nextBeatTick = 0;
  private samples?: Record<Instrument, AudioBuffer>;
  private loading?: Promise<void>;
  private timeline?: TransportClock;
  private startTick = 0;
  private startTime = 0;
  private endTick = Infinity;
  private finished?: { position: SongPosition; cutoff: number };
  private pausedAt?: number;
  private heldTick = 0;
  private pass = 0;
  private pointer = 0;
  private timer?: ReturnType<typeof setInterval>;
  private countIn?: { firstClick: number; beatSeconds: number };
  private cancelCalibration?: () => void;
  private scheduled: ScheduledHit[] = [];
  private generation = 0;
  onDiscard?: (predicate: (target: Target) => boolean) => void;

  constructor(readonly song: Song, readonly metronomeOnly = false) {
    this.bpm = song.bpm;
    this.length = songTicks(song);
    this.measureLength = measureTicks(song.ppqn, song.timeSignature);
  }

  get targets(): readonly Target[] { return this.scheduled; }
  get ended() { return !!this.finished; }
  get paused() { return this.pausedAt !== undefined && !this.finished; }

  get countInBeat() {
    if (!this.running || !this.countIn) return;
    const now = this.audioTime(performance.now());
    if (now >= this.startTime) return;
    const { firstClick, beatSeconds } = this.countIn;
    return Math.max(1, Math.floor((now - firstClick) / beatSeconds) + 1);
  }
  get scoringCutoff() { return this.finished?.cutoff ?? this.pausedAt; }

  get position() {
    const tick = this.currentTick();
    const pass = Math.max(0, Math.floor(tick / this.length));
    if (this.finished) return this.finished.position;
    return { tick: tick % this.length, pass };
  }

  audioTime(performanceMs: number) {
    const context = this.context;
    if (!context) return -Infinity;
    const stamp = context.getOutputTimestamp?.();
    if (stamp?.performanceTime && stamp.contextTime !== undefined) {
      return stamp.contextTime + (performanceMs - stamp.performanceTime) / 1000;
    }
    const time = context.currentTime - (context.baseLatency || 0) - (context.outputLatency || 0);
    return time + (performanceMs - performance.now()) / 1000;
  }

  scoringPositionAt(time: number): SongPosition | undefined {
    if (!(this.running || this.scoringCutoff !== undefined) || !this.timeline ||
        time < this.startTime - hitWindow || time >= (this.scoringCutoff ?? this.timeline.timeAt(this.endTick))) return;
    const tick = this.timeline.tickAt(time, this.metronomeOnly);
    const pass = Math.max(0, Math.floor(tick / this.length));
    return { pass, tick: tick - pass * this.length };
  }

  private currentTick() {
    if (!this.running || !this.timeline) return this.heldTick;
    return Math.min(this.endTick, this.timeline.tickAt(this.audioTime(performance.now())));
  }

  private async prepareContext() {
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: "interactive" });
      this.output = this.context.createDynamicsCompressor();
      this.output.connect(this.context.destination);
      this.context.onstatechange = () => {
        if (this.context?.state !== "running" && this.running) this.pause();
      };
    }
    await this.context.resume();
    return this.context;
  }

  async play({ fromStart = false } = {}) {
    if (this.running) return;
    this.cancelCalibration?.();
    const generation = ++this.generation;
    const context = await this.prepareContext();
    if (this.metronomeOnly && !this.metronomeBus) {
      this.metronomeBus = context.createGain();
      this.metronomeBus.gain.value = Number(this.metronome);
      this.metronomeBus.connect(this.output!);
    }
    if (!this.metronomeOnly && !this.samples) {
      this.loading ??= Promise.all(instruments.map(async instrument => {
        const response = await fetch(`/sounds/${instrument}.wav`);
        if (!response.ok) throw new Error("No se pudieron cargar los sonidos.");
        return [instrument, await context.decodeAudioData(await response.arrayBuffer())] as const;
      })).then(samples => {
        this.samples = Object.fromEntries(samples) as Record<Instrument, AudioBuffer>;
      }).finally(() => { this.loading = undefined; });
      await this.loading;
    }
    if (generation !== this.generation) return;
    if (this.finished || fromStart) this.heldTick = 0;
    this.discard(() => true);
    this.cancelClicks();
    this.finished = undefined;
    this.pausedAt = undefined;
    this.startTick = this.heldTick;
    this.endTick = this.loop ? Infinity : (Math.floor(this.startTick / this.length) + 1) * this.length;
    this.startPlaybackClock(context.currentTime);
    this.running = true;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  private startPlaybackClock(now: number) {
    this.startTime = now + .055;
    this.countIn = undefined;
    if (!this.metronomeOnly) {
      const [beats] = this.song.timeSignature;
      const beatTicks = this.measureLength / beats;
      const beatSeconds = ticksToSeconds(beatTicks, this.bpm, this.song.ppqn);
      this.countIn = { firstClick: this.startTime, beatSeconds };
      for (let beat = 0; beat < beats; beat++) {
        const time = this.startTime + beat * beatSeconds;
        this.clicks.push({ time, source: this.scheduleClick(this.output!, time, beat === 0) });
      }
      // Keep the click evenly spaced when resuming between two beats.
      const ticksToNextBeat = Math.ceil(this.startTick / beatTicks) * beatTicks - this.startTick;
      this.startTime += beatSeconds * beats - ticksToSeconds(ticksToNextBeat, this.bpm, this.song.ppqn);
    }
    this.timeline = new TransportClock(this.song.ppqn, this.bpm, this.startTick, this.startTime);
    this.resetCursor(this.startTick);
  }

  pause() {
    ++this.generation;
    if (!this.running) return;
    this.heldTick = this.currentTick();
    this.pausedAt = this.audioTime(performance.now());
    this.running = false;
    clearInterval(this.timer);
    this.stopScheduledAt(this.pausedAt);
  }

  finish() {
    if (this.finished || !this.timeline) return;
    const cutoff = this.pausedAt ?? this.audioTime(performance.now());
    if (this.running) this.heldTick = Math.min(this.endTick, this.timeline.tickAt(cutoff));
    this.running = false;
    this.finished = { position: this.position, cutoff };
    clearInterval(this.timer);
    this.stopScheduledAt(cutoff);
  }

  private stopScheduledAt(cutoff: number) {
    this.discard(target => target.time > cutoff);
    this.cancelClicks();
    for (const target of this.scheduled) target.source.stop();
  }

  setBpm(bpm: number) {
    this.bpm = bpm;
    if (!this.running || !this.timeline || !this.context) return;
    const now = this.context.currentTime;
    if (this.countIn && now < this.startTime) {
      this.discard(() => true);
      this.cancelClicks(now);
      this.startPlaybackClock(now);
      this.schedule();
      return;
    }
    const cutover = Math.max(this.startTime, now);
    const tick = this.timeline.changeTempo(bpm, cutover);
    this.discard(target => target.time >= cutover);
    this.cancelClicks(cutover);
    this.resetCursor(tick);
    this.schedule();
  }

  setLoop(loop: boolean) {
    this.loop = loop;
    if (!this.running) return;
    this.endTick = loop ? Infinity : (Math.floor(this.currentTick() / this.length) + 1) * this.length;
    this.discard(target => (target.pass + 1) * this.length > this.endTick);
    if (!loop && this.timeline) {
      this.cancelClicks(this.timeline.timeAt(this.endTick));
      this.nextBeatTick = Math.min(this.nextBeatTick, this.endTick);
    }
    if (!loop && this.pass * this.length >= this.endTick) {
      this.pass = this.endTick / this.length;
      this.pointer = 0;
    }
    this.schedule();
  }

  setMetronome(enabled: boolean) {
    this.metronome = enabled;
    if (this.metronomeBus) this.metronomeBus.gain.value = Number(enabled);
  }

  private cancelClicks(cutoff = -Infinity) {
    this.clicks = this.clicks.filter(({ time, source }) => {
      if (time < cutoff) return true;
      source.stop();
      return false;
    });
  }

  private resetCursor(tick: number) {
    const beat = this.measureLength / this.song.timeSignature[0];
    this.nextBeatTick = Math.ceil(tick / beat) * beat;
    if (this.metronomeOnly) return;
    const { hits } = this.song;
    this.pass = Math.floor(tick / this.length);
    const phase = tick - this.pass * this.length;
    const index = hits.findIndex(hit => hit.tick >= phase);
    this.pointer = index < 0 ? 0 : index;
    if (index < 0) this.pass++;
  }

  private discard(predicate: (target: Target) => boolean) {
    this.scheduled = this.scheduled.filter(target => {
      if (!predicate(target)) return true;
      target.source.stop();
      return false;
    });
    this.onDiscard?.(predicate);
  }

  private schedule() {
    if (!this.running || !this.context || !this.timeline) return;
    const now = this.context.currentTime;
    this.scheduleMetronome(now, this.timeline, this.metronomeBus ?? this.output!);
    if (!this.samples) return;
    const { hits } = this.song;
    this.scheduled = this.scheduled.filter(target => target.time >= now - .8);
    while (hits.length) {
      const hit = hits[this.pointer];
      const tick = this.pass * this.length + hit.tick;
      const time = this.timeline.timeAt(tick);
      if (tick >= this.endTick || time > now + lookahead) break;
      if (time >= now - clockEpsilon) {
        const source = this.context.createBufferSource();
        const gain = this.context.createGain();
        source.buffer = this.samples[hit.instrument];
        gain.gain.value = hit.velocity / 127 * trackGain[hit.instrument];
        source.connect(gain);
        gain.connect(this.output!);
        source.onended = () => { source.disconnect(); gain.disconnect(); };
        source.start(time);
        this.scheduled.push({
          index: this.pointer, pass: this.pass, time, instrument: hit.instrument, source,
        });
      }
      this.pointer++;
      if (this.pointer === hits.length) {
        this.pointer = 0;
        this.pass++;
      }
    }
    if (this.currentTick() >= this.endTick) {
      this.heldTick = this.endTick;
      this.running = false;
      this.finished = {
        position: { tick: this.length, pass: this.endTick / this.length - 1 },
        cutoff: this.timeline.timeAt(this.endTick),
      };
      clearInterval(this.timer);
    }
  }

  private scheduleMetronome(now: number, timeline: TransportClock, bus: AudioNode) {
    const beat = this.measureLength / this.song.timeSignature[0];
    this.clicks = this.clicks.filter(click => click.time + .04 > now);
    let time = timeline.timeAt(this.nextBeatTick);
    while (this.nextBeatTick < this.endTick && time <= now + lookahead) {
      if (time >= now - clockEpsilon) {
        this.clicks.push({ time, source: this.scheduleClick(bus, time, this.nextBeatTick % this.measureLength === 0) });
      }
      this.nextBeatTick += beat;
      time = timeline.timeAt(this.nextBeatTick);
    }
  }

  private scheduleClick(bus: AudioNode, time: number, accent: boolean) {
    const context = this.context!;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = accent ? 1400 : 950;
    gain.gain.setValueAtTime(.3, time);
    gain.gain.exponentialRampToValueAtTime(.001, time + .035);
    oscillator.connect(gain);
    gain.connect(bus);
    oscillator.start(time);
    oscillator.stop(time + .04);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    return oscillator;
  }

  async startCalibration(onStart: (start: number) => void) {
    this.pause();
    this.cancelCalibration?.();
    const generation = this.generation;
    const context = await this.prepareContext();
    if (generation !== this.generation) return;
    const start = context.currentTime + .12;
    const bus = context.createGain();
    bus.connect(this.output!);
    const interval = calibrationBeatMs / 1000;
    let beat = 0;
    const schedule = () => {
      while (start + beat * interval <= context.currentTime + .12) {
        const time = start + beat * interval;
        if (time >= context.currentTime - .01) this.scheduleClick(bus, time, beat % 4 === 0);
        beat++;
      }
    };
    const timer = setInterval(schedule, 25);
    this.cancelCalibration = () => { clearInterval(timer); bus.disconnect(); this.cancelCalibration = undefined; };
    onStart(start);
    schedule();
  }

  stopCalibration() {
    ++this.generation;
    this.cancelCalibration?.();
  }

  dispose() {
    this.pause();
    this.stopCalibration();
    void this.context?.close();
  }
}
