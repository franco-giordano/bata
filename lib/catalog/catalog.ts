import { fillsPractice } from "./fills-practice";
import { instruments, measureTicks, validateSong, type Song } from "../music/song";

// Step positions are transcribed from ../bata/src/model.ts, Lectura I.
const readingI = [
  { letter: "A", hihat: [0, 4, 8, 12], kick: [0, 8] },
  { letter: "F", hihat: [0, 2, 4, 6, 8, 10, 12, 14], kick: [0, 8, 10] },
  { letter: "J", hihat: [0, 2, 4, 6, 8, 10, 12, 14], kick: [0, 10, 14] },
];

const [readingA, readingF, readingJ] = readingI.map(({ letter, hihat, kick }): Song => {
  const ppqn = 1680;
  const timeSignature = [4, 4] as const;
  const bars = 16;
  const length = measureTicks(ppqn, timeSignature);
  const steps = { hihat, snare: [4, 12], kick };
  const hits = Array.from({ length: bars }, (_, bar) =>
    instruments.flatMap(instrument => steps[instrument].map(step => ({
      tick: bar * length + step * (ppqn / 4),
      instrument,
      velocity: 89,
    }))),
  ).flat().sort((a, b) => a.tick - b.tick);

  return validateSong({
    id: `reading-${letter.toLowerCase()}`,
    title: `Lectura I — ${letter}`,
    timeSignature,
    bars,
    bpm: 80,
    ppqn,
    hits,
  });
});

export const catalog = [readingA, readingF, readingJ, fillsPractice(readingF)];
