import assert from "node:assert/strict";
import { test } from "node:test";
import { Dot, Element } from "vexflow/bravura";
import { measureTicks, type Hit, type Song } from "../../lib/music/song";
import { writeGuidedVoice } from "../../lib/notation/engraving";

// The voice builder measures glyphs in Node without drawing a canvas.
Element.setTextMeasurementCanvas({
  getContext: () => ({ measureText: () => ({ width: 10, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 3 }) }),
} as unknown as HTMLCanvasElement);

function engrave(ticks: number[], timeSignature: Song["timeSignature"] = [4, 4]) {
  const hits: Hit[] = ticks.map(tick => ({ tick, instrument: "snare", velocity: 89 }));
  const song: Song = { id: "rhythm", title: "Rhythm", timeSignature, bars: 1, bpm: 80, ppqn: 480, hits };
  const length = measureTicks(song.ppqn, timeSignature);
  const { notes, voice, tuplets } = writeGuidedVoice(hits, song, length, false, !hits.length);
  assert.ok(voice.isComplete());
  const scale = length / voice.getTotalTicks().value();
  const written = notes.map(({ tick, note }) => [
    tick, note.getDuration(), Dot.getDots(note).length, note.isRest(), note.getTicks().value() * scale,
  ]);
  return { written, tuplets };
}

test("a dotted eighth and sixteenth fill the beat at 480 PPQN", () => {
  const { written, tuplets } = engrave([0, 360, 480]);
  assert.deepEqual(written.slice(0, 3), [
    [0, "8", 1, false, 360], [360, "16", 0, false, 120], [480, "4", 0, false, 480],
  ]);
  assert.equal(tuplets.length, 0);
});

test("double dots, offbeat attacks, and dotted rests use their written durations", () => {
  assert.deepEqual(engrave([0, 420]).written.slice(0, 2), [
    [0, "8", 2, false, 420], [420, "32", 0, false, 60],
  ]);
  assert.deepEqual(engrave([180, 240], [6, 8]).written.slice(0, 3), [
    [0, "16", 1, true, 180], [180, "32", 0, false, 60], [240, "8", 0, false, 240],
  ]);
  assert.deepEqual(engrave([0, 300, 480, 720]).written.slice(0, 5), [
    [0, "8", 0, false, 240], [240, "32", 0, true, 60], [300, "16", 1, false, 180],
    [480, "8", 0, false, 240], [720, "8", 0, false, 240],
  ]);
});

test("triplets retain their ratio and a silent measure keeps its bar rest", () => {
  const { written, tuplets } = engrave([0, 320, 480]);
  assert.deepEqual(tuplets.map(tuplet => [tuplet.getNoteCount(), tuplet.getNotesOccupied()]), [[3, 2]]);
  assert.deepEqual(written.slice(0, 3), [
    [0, "8", 0, false, 160], [160, "8", 0, true, 160], [320, "8", 0, false, 160],
  ]);
  assert.deepEqual(engrave([], [3, 8]).written, [[0, "1", 0, true, 720]]);
});
