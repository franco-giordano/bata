import { measureTicks, validateSong, type Hit, type MeasureCue, type Song } from "./song";

// Lectura II from Bata 1. Each cell has four subdivisions, played on the snare.
const cells = {
  A: [0, 1, 2, 3],
  B: [0, 2, 3],
  C: [0, 1, 2],
  D: [0, 1, 3],
} as const;

type Cell = keyof typeof cells;
type Fill = readonly [Cell] | readonly [Cell, Cell];

interface Section {
  name: string;
  bars: number;
  fills: Readonly<Partial<Record<number, Fill>>>;
}

// Section lengths follow Matthew Chan's trumpet chart with repeats expanded.
// Add a closing practice bar to match the Super Simple Drum chart's 83 bars.
// Fill positions are one-based within each section.
const sections: readonly Section[] = [
  { name: "Intro · guitarra", bars: 4, fills: { 4: ["C"] } },
  { name: "Intro · banda", bars: 4, fills: { 4: ["A"] } },
  { name: "Estrofa 1", bars: 12, fills: { 4: ["B"], 8: ["A", "D"], 12: ["C", "B"] } },
  { name: "Estribillo 1", bars: 4, fills: { 4: ["D"] } },
  { name: "Interludio 1", bars: 3, fills: { 3: ["C", "A"] } },
  { name: "Estrofa 2", bars: 8, fills: { 4: ["B", "D"], 8: ["A", "A"] } },
  { name: "Estribillo 2", bars: 4, fills: { 4: ["D", "A"] } },
  { name: "Interludio 2", bars: 3, fills: { 3: ["C", "C"] } },
  { name: "Solo de guitarra", bars: 10, fills: { 4: ["D", "B"], 8: ["A", "C"], 10: ["A"] } },
  { name: "Estrofa 3", bars: 8, fills: { 4: ["B", "C"], 8: ["B", "A"] } },
  { name: "Estribillo 3", bars: 7, fills: { 4: ["D", "D"], 7: ["D"] } },
  { name: "Outro", bars: 16, fills: { 4: ["A", "B"], 8: ["B", "B"], 12: ["C", "D"], 16: ["D", "C"] } },
];

export function alwaysOnTheRun(readingF: Song): Song {
  const { ppqn, timeSignature } = readingF;
  const barLength = measureTicks(ppqn, timeSignature);
  const groove = readingF.hits.filter(hit => hit.tick < barLength);
  const hits: Hit[] = [];
  const cues: Record<number, MeasureCue> = {};
  let bar = 0;

  for (const section of sections) {
    for (let localBar = 1; localBar <= section.bars; localBar++, bar++) {
      const ending = section.fills[localBar] ?? [];
      const start = bar * barLength;
      const cutoff = barLength - ending.length * ppqn;
      for (const hit of groove) {
        if (hit.tick < cutoff) hits.push({ ...hit, tick: start + hit.tick });
      }
      for (const [index, cell] of ending.entries()) {
        const beatStart = start + cutoff + index * ppqn;
        for (const step of cells[cell]) {
          hits.push({ tick: beatStart + step * (ppqn / 4), instrument: "snare", velocity: 89 });
        }
      }
      if (localBar === 1 || ending.length) {
        cues[bar] = {
          section: localBar === 1 ? { name: section.name, bars: section.bars } : undefined,
          fill: ending.length ? ending.join(" + ") : undefined,
        };
      }
    }
  }

  return validateSong({
    id: "always-on-the-run", title: "Always on the Run", artist: "Lenny Kravitz",
    bpm: 72, bars: bar, ppqn, timeSignature, hits, cues,
  });
}
