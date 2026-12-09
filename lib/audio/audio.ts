export function audioTime(context: AudioContext, performanceMs: number) {
  const stamp = context.getOutputTimestamp?.();
  if (stamp?.performanceTime && stamp.contextTime !== undefined) {
    return stamp.contextTime + (performanceMs - stamp.performanceTime) / 1000;
  }
  const time = context.currentTime - (context.baseLatency || 0) - (context.outputLatency || 0);
  return time + (performanceMs - performance.now()) / 1000;
}

export function scheduleClick(bus: AudioNode, time: number, accent: boolean) {
  const context = bus.context;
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
