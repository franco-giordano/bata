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
  id: string;
  name: string;
  bars: number;
  fills: Readonly<Partial<Record<number, Fill>>>;
}

// The practice chart shortens each section of the 83-bar arrangement.
// Fill positions are one-based within each section.
const sections: readonly Section[] = [
  { id: "guitarIntro", name: "Intro · guitarra", bars: 2, fills: { 2: ["C"] } },
  { id: "bandIntro", name: "Intro · banda", bars: 2, fills: { 2: ["A"] } },
  { id: "verse1", name: "Estrofa 1", bars: 6, fills: { 2: ["B"], 4: ["A", "D"], 6: ["C", "B"] } },
  { id: "chorus1", name: "Estribillo 1", bars: 2, fills: { 2: ["D"] } },
  { id: "interlude1", name: "Interludio 1", bars: 2, fills: { 2: ["C", "A"] } },
  { id: "verse2", name: "Estrofa 2", bars: 4, fills: { 2: ["B", "D"], 4: ["A", "A"] } },
  { id: "chorus2", name: "Estribillo 2", bars: 2, fills: { 2: ["D", "A"] } },
  { id: "interlude2", name: "Interludio 2", bars: 2, fills: { 2: ["C", "C"] } },
  { id: "guitarSolo", name: "Solo de guitarra", bars: 5, fills: { 2: ["D", "B"], 5: ["A", "C"] } },
  { id: "verse3", name: "Estrofa 3", bars: 4, fills: { 2: ["B", "C"], 4: ["B", "A"] } },
  { id: "chorus3", name: "Estribillo 3", bars: 3, fills: { 3: ["D", "D"] } },
  { id: "outro", name: "Outro", bars: 8, fills: { 2: ["A", "B"], 4: ["B", "B"], 6: ["C", "D"], 8: ["D", "C"] } },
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
          section: localBar === 1 ? { id: section.id, name: section.name, bars: section.bars } : undefined,
          fill: ending.length ? ending.join(" + ") : undefined,
        };
      }
    }
  }

  return validateSong({
    id: "always-on-the-run", title: "Always on the Run", artist: "Lenny Kravitz",
    bpm: 85, bars: bar, ppqn, timeSignature, hits, cues,
  });
}
