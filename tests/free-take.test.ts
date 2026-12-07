import assert from "node:assert/strict";
import { test } from "node:test";
import { ticksToSeconds, TransportClock } from "../lib/clock";
import { FreeTake } from "../lib/free-take";
import { controlKey, midiControl, type InputHit, type PadInput } from "../lib/input";
import { PadPractice } from "../lib/pad-practice";
import { automatic, freeBarTicks, freePpqn, tickNumber, tupletRatios, type NoteValue } from "../lib/rhythm";
import { SerialDecoder } from "../lib/serial";
import type { Instrument } from "../lib/song";

const arduino = (id: string) => ({ profile: "arduino", id });

function record(take: FreeTake, tick: number, instrument: Instrument = "snare", velocity = 90) {
  const pass = Math.max(0, Math.floor(tick / freeBarTicks));
  take.strike({ pass, tick: tick - pass * freeBarTicks }, instrument, {
    control: arduino("1"), onset: tick / 2, velocity,
  });
}

test("six written triplet values survive timing variation at slow, medium and fast tempos", () => {
  for (const bpm of [60, 112, 220]) {
    const clock = new TransportClock(freePpqn, bpm, 0, 1);
    for (const value of [2, 4, 8, 16, 32, 64]) {
      const span = freeBarTicks * 2 / value;
      const step = span / 3;
      const stepTime = ticksToSeconds(step, bpm, freePpqn);
      const start = value === 2 ? 0 : 2 * freePpqn;
      const take = new FreeTake();
      for (const [index, variation] of [.025, -.09, .08].entries()) {
        const onset = clock.timeAt(start + index * step) + variation * Math.min(.22, stepTime);
        record(take, clock.tickAt(onset));
      }
      for (const live of [true, false]) {
        if (!live) take.finish(0);
        const groups = take.measure(0).voices.snare.filter(group => group.ratio);
        assert.equal(groups.length, 1, `${bpm} BPM, 1/${value}, live=${live}`);
        const [group] = groups;
        assert.deepEqual([group.start, group.span, group.value, group.ratio], [start, span, value, { count: 3, occupied: 2 }]);
        assert.deepEqual(group.slots.map(slot => tickNumber(slot.tick)), [start, start + step, start + 2 * step]);
        assert.ok(group.slots.every(slot => slot.strikes.length === 1));
      }
    }
  }
});

test("straight eighths and sixteenths stay readable through changes in timing across nine bars", () => {
  const patterns = [
    { value: 8, positions: [0, 840, 1680, 2520, 3360, 4200, 5040, 5880] },
    { value: 16, positions: [0, 420, 840, 1260, 1680, 2100, 2520, 2940] },
    { value: 16, positions: [0, 420, 1680, 2100, 3360, 3780, 5040, 5460] },
  ];
  const phases = [-.17, -.14, -.06, .04, .14, .19, .08, -.04, -.12];
  const jitter = [.014, -.044, .064, .041, -.056, .082, -.071, -.017];

  for (const bpm of [70, 112, 174]) {
    const clock = new TransportClock(freePpqn, bpm, 0, 1);
    for (const { positions, value } of patterns) {
      const take = new FreeTake();
      const stepTime = ticksToSeconds(freeBarTicks / value, bpm, freePpqn);
      for (const [bar, phase] of phases.entries()) {
        for (const [index, local] of positions.entries()) {
          const onset = clock.timeAt(bar * freeBarTicks + local) + phase * stepTime +
            jitter[(index + bar) % jitter.length] * Math.min(stepTime, .3);
          record(take, clock.tickAt(onset, true));
        }
      }
      for (const live of [true, false]) {
        if (!live) take.finish(phases.length - 1);
        assert.equal(take.strikes.length, phases.length * positions.length);
        const measures = take.measures("keep", live ? phases.length - 1 : undefined);
        assert.equal(measures.length, phases.length);
        for (const { index, hits, voices } of measures) {
          const context = `${bpm} BPM, bar ${index + 1}, 1/${value}, live=${live}`;
          assert.deepEqual(hits.snare.map(hit => hit.tick), positions, context);
          assert.ok(voices.snare.every(group => !group.ratio && group.value <= value), context);
        }
      }
    }
  }
});

test("a regular offbeat figure keeps its sixteenth-note positions", () => {
  const take = new FreeTake();
  const positions = Array.from({ length: 8 }, (_, index) => 420 + 840 * index);
  for (const tick of positions) record(take, tick);
  take.finish(0);
  const { hits, voices } = take.measure(0);
  assert.deepEqual(hits.snare.map(hit => hit.tick), positions);
  assert.ok(voices.snare.every(group => !group.ratio && group.value === 16));
});

test("fast attacks ending just before the barline stay in their own bar", () => {
  const take = new FreeTake();
  const positions = [freeBarTicks - 210, freeBarTicks - 140, freeBarTicks - 70];
  for (const tick of [...positions, freeBarTicks]) record(take, tick);
  take.finish(1);
  assert.deepEqual(take.measure(0).hits.snare.map(hit => hit.tick), positions);
  assert.deepEqual(take.measure(1).hits.snare.map(hit => hit.tick), [0]);
});

test("straight, tuplet and rest members retain independent instrument rhythms", () => {
  const take = new FreeTake();
  for (const tick of [0, 420, 840, 1260, 1680, 2240, 2800, 3360, 5040]) record(take, tick, "snare");
  for (const tick of [0, 1680, 3360, 5040]) record(take, tick, "kick");
  for (const tick of [0, 2240, 4480]) record(take, tick, "hihat");
  take.finish(0);
  const { voices } = take.measure(0);
  assert.deepEqual(voices.snare.filter(group => group.ratio).map(group => [group.start, group.span]), [[1680, 1680]]);
  assert.ok(voices.snare.some(group => !group.ratio && group.value === 16 && group.slots[0].strikes.length));
  assert.equal(voices.hihat[0].ratio?.count, 3);
  assert.equal(voices.hihat[0].span, freeBarTicks);
  assert.ok(voices.kick.every(group => !group.ratio && group.value === 4));
  take.edit(0, "hihat", 2240, "remove");
  assert.deepEqual(take.measure(0).voices.hihat[0].slots.map(slot => slot.strikes.length), [1, 0, 1]);
});

test("distinct tuplet ratios retain exact ticks and fractions through ratio fifteen", () => {
  assert.deepEqual(tupletRatios.map(({ count }) => count), [3, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]);
  for (const ratio of tupletRatios) {
    const { count, occupied } = ratio;
    const take = new FreeTake();
    for (let index = 0; index < count; index++) record(take, freeBarTicks * index / count);
    take.finish(0);
    assert.deepEqual(take.measure(0).voices.snare[0].ratio, ratio);
    take.reinterpret(0, { kind: "tuplet", count, value: occupied as NoteValue });
    const [group] = take.measure(0).voices.snare;
    assert.deepEqual(group.ratio, ratio);
    assert.equal(group.slots.length, count);
    for (const [index, slot] of group.slots.entries()) {
      assert.equal(slot.strikes.length, 1);
      const numerator = freeBarTicks * index;
      if (numerator % count === 0) assert.equal(slot.tick, numerator / count);
      else {
        assert.equal(typeof slot.tick, "object");
        if (typeof slot.tick !== "number") assert.equal(slot.tick.numerator * count, numerator * slot.tick.denominator);
      }
    }
  }
});

test("silent cycles can be shown or reused without moving the recorded strikes", () => {
  const take = new FreeTake();
  assert.deepEqual(take.measures("repeat", 3).map(bar => bar.index), [3]);
  assert.deepEqual(take.measures("keep", 3).map(bar => bar.index), [0, 1, 2, 3]);
  record(take, 3 * freeBarTicks + 1680.25);
  record(take, 4 * freeBarTicks - 9.5, "hihat");
  assert.deepEqual(take.measures("repeat", 3).map(bar => bar.index), [3]);
  assert.deepEqual(take.measures("repeat", 6).map(bar => bar.index), [3, 4, 6]);
  take.finish(6);
  assert.deepEqual(take.measures().map(bar => bar.index), [3, 4]);
  assert.deepEqual(take.measures("keep").map(bar => bar.index), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(take.measure(4).hits.hihat[0].tick, 0);
  assert.equal(take.strikes[1].tick, 4 * freeBarTicks - 9.5);
  take.clear();
  assert.deepEqual(take.measures("keep").map(bar => bar.index), [0]);
  assert.equal(take.strikes.length, 0);
});

test("repeated and uncertain strikes survive edits, reinterpretation and undo", () => {
  const take = new FreeTake();
  record(take, 416.3, "kick", 77);
  record(take, 425.9, "kick", 87);
  record(take, 1901.31, "kick", 95);
  const recorded = structuredClone(take.strikes);
  take.finish(0);
  const before = take.measure(0);
  assert.equal(before.hits.kick.length, 3);
  assert.equal(before.hits.kick.filter(hit => hit.tick === 420).length, 2);
  take.edit(0, "kick", 420, "move", 840);
  assert.equal(take.measure(0).hits.kick.find(hit => hit.tick === 840)?.velocity, 87);
  take.edit(0, "kick", 840, "remove");
  take.edit(0, "hihat", 1260, "add");
  const edited = take.measure(0);
  assert.deepEqual([edited.hits.kick.length, edited.hits.hihat.length], [2, 1]);

  take.reinterpret(0, { kind: "straight", value: 8 });
  assert.deepEqual(take.measure(0).hits.kick.map(hit => hit.velocity).sort(), [77, 87, 95]);
  assert.equal(take.measure(0).hits.hihat.length, 0);
  assert.equal(take.undo(), 0);
  assert.equal(take.measure(0), edited);
  take.reinterpret(0, automatic);
  assert.deepEqual(take.measure(0), before);
  take.undo();
  take.undo();
  take.undo();
  take.undo();
  assert.equal(take.measure(0), before);
  assert.equal(take.canUndo, false);
  assert.deepEqual(take.strikes, recorded);
});

class ReplayInput implements PadInput {
  readonly status = "connected";
  readonly deliveryAllowanceMs = 70;
  private listener?: Parameters<PadInput["subscribe"]>[0];

  constructor(readonly profile: string) {}
  async connect() {}
  async disconnect() {}
  subscribe(listener: Parameters<PadInput["subscribe"]>[0]) {
    this.listener = listener;
    listener.status(this.status);
    return () => { this.listener = undefined; };
  }
  send(hit: InputHit) { this.listener?.hit(hit); }
}

test("Arduino CSV and future MIDI identities replay through the same take across tempo changes and stop", () => {
  const midi = [midiControl("kit A", 9, 38), midiControl("kit B", 9, 38), midiControl("kit A", 10, 38), midiControl("kit A", 9, 42)];
  assert.equal(new Set(midi.map(controlKey)).size, 4);
  const serial = [arduino("1"), arduino("2"), arduino("3"), arduino("4")];
  const instruments: Instrument[] = ["snare", "kick", "hihat", "kick"];
  const assignments = Object.fromEntries([serial, midi].flatMap(controls =>
    controls.map((control, index) => [controlKey(control), instruments[index]])));
  const captures = [serial, midi].map(controls => {
    const take = new FreeTake();
    const input = new ReplayInput(controls[0].profile);
    const timeline = new TransportClock(freePpqn, 80, 0, 1);
    const decoder = new SerialDecoder();
    const clock = {
      scoringCutoff: undefined as number | undefined,
      targets: [],
      audioTime: (ms: number) => ms / 1000,
      scoringPositionAt(time: number) {
        if (time < 1 || time >= (this.scoringCutoff ?? Infinity)) return;
        const absolute = timeline.tickAt(time);
        return { pass: Math.floor(absolute / freeBarTicks), tick: absolute % freeBarTicks };
      },
    };
    const practice = new PadPractice(input, clock, assignments, () => {}, () => {});
    practice.correction = 12;
    practice.onFreeHit = (position, instrument, hit) => take.strike(position, instrument, hit);
    const send = (index: number, onset: number, delay = 15) => {
      if (input.profile === "arduino") {
        decoder.push(new TextEncoder().encode(`${index + 1},1023,${onset}\n`), onset + delay, hit => input.send(hit));
      } else input.send({ control: controls[index], onset, velocity: 127 });
    };
    send(0, 1012);
    send(1, 1427);
    timeline.changeTempo(120, 2.5);
    send(2, 2113, 33); // Received after the tempo change with an earlier calibrated onset.
    send(3, 2914);
    clock.scoringCutoff = 3.6;
    assert.equal(practice.readyToReview(3660), false);
    send(0, 3589, 66);
    send(0, 3630); // Calibrated onset is after stop.
    assert.equal(practice.readyToReview(3683), true);
    practice.closeTake(false);
    send(0, 3595);
    take.finish(1);
    assert.equal(take.strikes.length, 5);
    assert.deepEqual(take.strikes.map(strike => strike.onset), [1000, 1415, 2101, 2902, 3577]);
    assert.ok(Math.abs(take.strikes[2].tick - (2.101 - 1) * 2240) < 1e-9);
    assert.ok(Math.abs(take.strikes[3].tick - (3360 + .402 * 3360)) < 1e-9);
    assert.deepEqual(take.strikes.map(strike => strike.control), [0, 1, 2, 3, 0].map(index => controls[index]));
    practice.dispose();
    return { strikes: take.strikes.map(({ control: _control, ...strike }) => strike), measures: take.measures() };
  });
  assert.deepEqual(captures[0], captures[1]);
});
