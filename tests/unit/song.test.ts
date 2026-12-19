import assert from "node:assert/strict";
import { test } from "node:test";
import { getCatalog } from "../../lib/catalog/catalog";
import { TransportClock, ticksToSeconds } from "../../lib/audio/clock";
import { groupMeasures, instruments, measureTicks, songTicks, validateSong, type Song } from "../../lib/music/song";

const catalog = getCatalog();

test("each of the 16 bars matches the source Lectura I tracks", () => {
  const source = [
    ["1000100010001000", "0000100000001000", "1000000010000000"],
    ["1010101010101010", "0000100000001000", "1000000010100000"],
    ["1010101010101010", "0000100000001000", "1000000000100010"],
  ];
  for (const [index, song] of catalog.filter(song => song.id.startsWith("reading-")).entries()) {
    assert.deepEqual([song.bars, song.bpm, song.timeSignature, song.ppqn], [16, 80, [4, 4], 1680]);
    for (const bar of groupMeasures(song)) {
      for (const [voice, track] of instruments.entries()) {
        const steps = Array(16).fill(0);
        for (const hit of bar[track]) steps[hit.tick / 420] = 1;
        assert.equal(steps.join(""), source[index][voice]);
      }
    }
  }
});

test("Fills Practice fits every single cell and ordered pair into the final beats", () => {
  const lesson = catalog.find(song => song.id === "fills-practice")!;
  const readingF = catalog.find(song => song.id === "reading-f")!;
  const [groove] = groupMeasures(readingF);
  const bars = groupMeasures(lesson);
  assert.equal(lesson.bars, 42);
  assert.equal(lesson.bpm, 85);
  assert.deepEqual(lesson.timeSignature, [4, 4]);
  assert.deepEqual(Object.entries(lesson.sections ?? {}).map(([bar, section]) => [Number(bar) + 1, section?.bars]),
  [[1, 2], [3, 2], [5, 6], [11, 2], [13, 2], [15, 4], [19, 2], [21, 2], [23, 5], [28, 4], [32, 3], [35, 8]]);

  const [a, b, c, d] = ["1111", "1011", "1110", "1101"];
  const endings: Partial<Record<number, string[]>> = {
    2: [c], 4: [a], 6: [b], 8: [a, d], 10: [c, b], 12: [d], 14: [c, a], 16: [b, d], 18: [a, a],
    20: [d, a], 22: [c, c], 24: [d, b], 27: [a, c], 29: [b, c], 31: [b, a], 34: [d, d],
    36: [a, b], 38: [b, b], 40: [c, d], 42: [d, c],
  };
  const barLength = measureTicks(lesson.ppqn, lesson.timeSignature);
  for (const [index, bar] of bars.entries()) {
    const rhythms = endings[index + 1];
    if (!rhythms) {
      assert.deepEqual(bar, groove);
      continue;
    }
    const cutoff = barLength - rhythms.length * lesson.ppqn;
    const snareHits = rhythms.flatMap((cell, beat) =>
      [...cell].flatMap((hit, step) =>
        hit === "1" ? [{ tick: cutoff + (beat + step / 4) * lesson.ppqn, instrument: "snare", velocity: 89 }] : []));
    for (const instrument of instruments) {
      assert.deepEqual(bar[instrument].filter(hit => hit.tick < cutoff), groove[instrument].filter(hit => hit.tick < cutoff));
    }
    assert.deepEqual(bar.snare.filter(hit => hit.tick >= cutoff), snareHits);
    assert.ok([...bar.hihat, ...bar.kick].every(hit => hit.tick < cutoff));
  }
});

const song: Song = {
  id: "subdivisions", title: "Subdivisiones", timeSignature: [7, 8], bpm: 80, ppqn: 1680, bars: 3,
  hits: [
    { tick: 0, instrument: "snare", velocity: 80 },
    { tick: 0, instrument: "kick", velocity: 80 },
    { tick: 240, instrument: "kick", velocity: 80 },
    { tick: 336, instrument: "snare", velocity: 80 },
    { tick: 560, instrument: "hihat", velocity: 80 },
    { tick: 5880 + 240, instrument: "hihat", velocity: 80 },
  ],
};

test("mixed subdivisions and silent bars retain exact ticks at 1680 and 3360 PPQN", () => {
  validateSong(song);
  const bars = groupMeasures(song);
  assert.deepEqual(bars.map(bar => Object.values(bar).flat().length), [5, 1, 0]);
  assert.deepEqual(bars[0].kick.map(hit => hit.tick), [0, 240]);
  assert.deepEqual(bars[0].snare.map(hit => hit.tick), [0, 336]);
  assert.equal(bars[0].hihat[0].tick, 560);
  assert.equal(bars[1].hihat[0].tick, 240);
  const doubled = validateSong({
    ...song,
    ppqn: 3360,
    hits: song.hits.map(hit => ({ ...hit, tick: hit.tick * 2 })),
  });
  assert.equal(songTicks(doubled), songTicks(song) * 2);
  const timings = (value: Song) => value.hits.map(hit => ticksToSeconds(hit.tick, value.bpm, value.ppqn));
  assert.deepEqual(timings(doubled), timings(song));
});

test("invalid ticks, boundaries and velocities are rejected", () => {
  for (const tick of [-1, .5, songTicks(song), Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validateSong({ ...song, hits: [{ ...song.hits[0], tick }] }), RangeError);
  }
  assert.throws(() => validateSong({ ...song, hits: [...song.hits].reverse() }), RangeError);
  assert.throws(() => validateSong({ ...song, hits: [{ ...song.hits[0], velocity: 128 }] }), RangeError);
  assert.throws(() => measureTicks(2, [1, 7]), RangeError);
  assert.throws(() => songTicks({ ...song, bars: Number.MAX_SAFE_INTEGER }), RangeError);
});

test("tempo changes preserve position and timing scale", () => {
  for (const ppqn of [1680, 3360]) {
    const clock = new TransportClock(ppqn, 80, 0, 1);
    assert.equal(clock.tickAt(1.75), ppqn);
    assert.equal(clock.changeTempo(120, 1.75), ppqn);
    assert.equal(clock.tickAt(1.375), ppqn / 2);
    assert.equal(clock.tickAt(2), ppqn * 1.5);
    assert.equal(clock.timeAt(ppqn * 2), 2.25);
  }
});

test("hi-hat variations repeat each PDF groove for four bars with an extra kick in each a variant", () => {
  const lesson = catalog.find(song => song.id === "hi-hat-variations")!;
  const bars = groupMeasures(lesson);
  assert.deepEqual([lesson.bpm, bars.length], [80, 72]);
  const hats = ["11101110", "11011101", "10111011", "01111111", "10101111", "10101110", "11101011", "11011010", "10100111"];
  for (const [index, bar] of bars.entries()) {
    const exercise = Math.floor(index / 8);
    const alternate = index % 8 >= 4;
    if (index % 4 === 0) {
      const name = String(exercise + 1) + (alternate ? "a" : "");
      assert.equal(lesson.sections?.[index]?.name, name);
      assert.equal(lesson.sections?.[index]?.bars, 4);
    }
    const steps = (instrument: keyof typeof bar) => bar[instrument].map(hit => hit.tick / 420);
    assert.deepEqual(steps("kick"), alternate ? [0, 8, 10] : [0, 8]);
    assert.deepEqual(steps("snare"), [4, 12]);
    assert.deepEqual(steps("hihat"), [...hats[exercise].repeat(2)].flatMap((bit, i) => bit === "1" ? [i] : []));
  }
});
