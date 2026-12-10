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
  assert.deepEqual(Object.entries(lesson.cues ?? {}).flatMap(([bar, cue]) =>
    cue?.section ? [[Number(bar) + 1, cue.section.bars]] : []),
  [[1, 2], [3, 2], [5, 6], [11, 2], [13, 2], [15, 4], [19, 2], [21, 2], [23, 5], [28, 4], [32, 3], [35, 8]]);

  const source = new Map([
    ["A", "1111"], ["B", "1011"], ["C", "1110"], ["D", "1101"],
  ]);
  const played = new Set<string>();
  const barLength = measureTicks(lesson.ppqn, lesson.timeSignature);
  for (const [index, bar] of bars.entries()) {
    const fill = lesson.cues?.[index]?.fill;
    if (!fill) {
      assert.deepEqual(bar, groove);
      continue;
    }
    assert.ok(!played.has(fill), `Repeated fill ${fill}`);
    played.add(fill);
    const rhythms = fill.split(" + ");
    assert.ok(rhythms.length === 1 || rhythms.length === 2);
    const cutoff = barLength - rhythms.length * lesson.ppqn;
    const snareTicks = rhythms.flatMap((cell, beat) =>
      [...source.get(cell)!].flatMap((hit, step) =>
        hit === "1" ? [cutoff + (beat + step / 4) * lesson.ppqn] : []));
    for (const instrument of instruments) {
      assert.deepEqual(bar[instrument].filter(hit => hit.tick < cutoff), groove[instrument].filter(hit => hit.tick < cutoff));
    }
    assert.deepEqual(bar.snare.filter(hit => hit.tick >= cutoff).map(hit => hit.tick), snareTicks);
    assert.ok([...bar.hihat, ...bar.kick].every(hit => hit.tick < cutoff));
  }
  const cells = [...source.keys()];
  assert.deepEqual(played, new Set([...cells, ...cells.flatMap(first => cells.map(second => `${first} + ${second}`))]));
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
