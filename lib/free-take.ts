import type { SongPosition } from "./scoring";
import { measureTicks, type Hit, type MeasureHits, type Song } from "./song";

export const freeSong: Song = {
  id: "free", title: "Modo libre", bpm: 80, ppqn: 1680, timeSignature: [4, 4], bars: 1, hits: [],
};

const empty: MeasureHits = { hihat: [], snare: [], kick: [] };
const barLength = measureTicks(freeSong.ppqn, freeSong.timeSignature);
const sixteenth = freeSong.ppqn / 4;

export class FreeTake {
  private readonly written = new Map<number, MeasureHits>();

  strike({ pass, tick }: SongPosition, instrument: Hit["instrument"], velocity: number) {
    const rounded = Math.round(tick / sixteenth) * sixteenth;
    const bar = pass + Math.floor(rounded / barLength);
    const local = rounded % barLength;
    const voices = this.written.get(bar) ?? empty;
    const hits = [...voices[instrument], { tick: local, instrument, velocity }];
    hits.sort((a, b) => a.tick - b.tick);
    this.written.set(bar, { ...voices, [instrument]: hits });
  }

  measures(current?: number) {
    const bars = [...this.written.keys()].filter(bar => current === undefined || bar <= current).sort((a, b) => a - b);
    const measures = bars.map(bar => this.written.get(bar)!);
    // Silent clock cycles reuse the blank measure at the end of the sheet.
    if (!measures.length || (current !== undefined && bars.at(-1) !== current)) measures.push(empty);
    return measures;
  }

  clear() { this.written.clear(); }
}
