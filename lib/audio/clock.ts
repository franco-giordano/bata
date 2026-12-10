export function ticksToSeconds(ticks: number, bpm: number, ppqn: number) {
  return ticks * 60 / (bpm * ppqn);
}

interface Anchor {
  tick: number;
  seconds: number;
  bpm: number;
}

// Time is in AudioContext seconds. Position is cumulative across loop passes.
export class TransportClock {
  private anchor: Anchor;
  private readonly previous: Anchor[] = [];

  constructor(readonly ppqn: number, bpm: number, tick: number, seconds: number) {
    this.anchor = { tick, seconds, bpm };
  }

  tickAt(seconds: number, includeLeadIn = false) {
    let anchor = this.anchor;
    for (let index = this.previous.length - 1; seconds < anchor.seconds && index >= 0; index--) {
      anchor = this.previous[index];
    }
    const elapsed = seconds - anchor.seconds;
    const ticks = (includeLeadIn ? elapsed : Math.max(0, elapsed)) / ticksToSeconds(1, anchor.bpm, this.ppqn);
    return anchor.tick + ticks;
  }

  timeAt(tick: number) {
    return this.anchor.seconds + ticksToSeconds(tick - this.anchor.tick, this.anchor.bpm, this.ppqn);
  }

  changeTempo(bpm: number, seconds: number) {
    const tick = this.tickAt(seconds);
    if (seconds > this.anchor.seconds) this.previous.push(this.anchor);
    this.anchor = { tick, seconds, bpm };
    return tick;
  }
}
