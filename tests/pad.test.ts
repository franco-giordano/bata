import assert from "node:assert/strict";
import { test } from "node:test";
import { Calibration, calibrationBeatMs } from "../lib/calibration";
import { controlKey, type InputHit, type InputStatus, type PadInput } from "../lib/input";
import { PadPractice, assignmentStorageKey, isInstrument, readSettings } from "../lib/pad-practice";
import { emptyTotals, Scorer, type Target } from "../lib/scoring";
import { ARDUINO_PROFILE, SerialDecoder, SerialInput } from "../lib/serial";

const bytes = (text: string) => new TextEncoder().encode(text);
const control = (id: string) => ({ profile: ARDUINO_PROFILE, id });

class FakeInput implements PadInput {
  readonly profile = ARDUINO_PROFILE;
  readonly deliveryAllowanceMs = 70;
  status: InputStatus = "disconnected";
  private listener?: Parameters<PadInput["subscribe"]>[0];
  subscribe(listener: Parameters<PadInput["subscribe"]>[0]) {
    this.listener = listener;
    listener.status(this.status);
    return () => { this.listener = undefined; };
  }
  async connect() {
    this.status = "connected";
    this.listener?.status(this.status);
  }
  async disconnect() {
    this.status = "disconnected";
    this.listener?.status(this.status);
  }
  hit(hit: InputHit) { this.listener?.hit(hit); }
}

function serialStream() {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  let closes = 0;
  let opens = 0;
  const serial = {
    async requestPort() {
      return {
        readable: new ReadableStream<Uint8Array>({ start: controller => { stream = controller; } }),
        async open({ baudRate }: { baudRate: number }) { assert.equal(baudRate, 115200); opens++; },
        async close() { closes++; },
      };
    },
  };
  return { serial, get stream() { return stream; }, get closes() { return closes; }, get opens() { return opens; } };
}

test("chunked serial fixtures honor firmware headers, IDs, peak bounds and rollover", () => {
  const decoder = new SerialDecoder();
  const hits: InputHit[] = [];
  const push = (text: string, time: number) => decoder.push(bytes(text), time, hit => hits.push(hit));
  push("BATA,10,30\r\n2,102", 4004);
  push("3,1000\n", 4010);
  push("GOLPE | intensidad: 0/1023 | tiempo: 1040 ms\n", 4044);
  push("4,1024,1200\n3,1,4294967296\n" + "9".repeat(130) + "\n", 4100);
  push("3,511,0\n", 5010);
  assert.deepEqual(hits, [
    { control: control("2"), onset: 4000, velocity: 127 },
    { control: control("1"), onset: 4030, velocity: 1 },
    { control: control("3"), onset: 5000, velocity: 64 },
  ]);
});

test("equivalent serial and fake hits produce identical scoring after saved remapping", async () => {
  const fixture = serialStream();
  let now = 0;
  const serial = new SerialInput(fixture.serial, () => now);
  const fake = new FakeInput();
  const scenarios = [
    { input: serial, feed: async (text: string) => {
      fixture.stream.enqueue(bytes(text));
      await new Promise<void>(resolve => setImmediate(resolve));
    } },
    { input: fake, feed: async (_: string, hit: InputHit) => fake.hit(hit) },
  ];
  const results = [];
  for (const { input, feed } of scenarios) {
    now = 0;
    let stored = "{}";
    const storage = { getItem: () => stored };
    const targets: Target[] = [
      { index: 0, instrument: "kick", time: 2, pass: 0 },
      { index: 1, instrument: "snare", time: 2, pass: 0 },
      { index: 2, instrument: "kick", time: 3, pass: 0 },
      { index: 3, instrument: "kick", time: 4, pass: 1 },
    ];
    const clock = {
      targets, audioTime: (ms: number) => ms / 1000,
      scoringPositionAt: (seconds: number) => ({ pass: Number(seconds >= 4), tick: Math.round(seconds * 1000) }),
    };
    const persist = (assignments: Record<string, string>) => { stored = JSON.stringify(assignments); };
    persist({ [controlKey({ profile: "midi", id: "1" })]: "hihat" });
    const setup = () => new PadPractice(input, clock, readSettings(storage, assignmentStorageKey, isInstrument),
      () => {}, persist, () => now);
    let practice = setup();
    await input.connect();
    const strike = async (id: string, onset: number, jitter = 0) => {
      now = onset + 15 + jitter;
      await feed(`${id},1023,${onset}\n`, { control: control(id), velocity: 127, onset });
    };

    await strike("1", 800);
    assert.equal(practice.lastHit?.control.id, "1");
    assert.equal(practice.scorer.result(0), undefined);
    practice.learning = "snare";
    await strike("1", 900);
    assert.equal(practice.assignments[controlKey(control("1"))], "snare");
    practice.learning = "kick";
    await strike("1", 1000);
    practice.learning = "snare";
    await strike("2", 1100);
    assert.equal(practice.scorer.result(0), undefined);
    await input.disconnect();
    practice.dispose();

    practice = setup();
    await input.connect();
    assert.equal(practice.assignments[controlKey(control("1"))], "kick");
    assert.equal(practice.assignments[controlKey({ profile: "midi", id: "1" })], "hihat");
    practice.correction = 10;
    await strike("1", 2010);
    await strike("2", 2055, 12);
    await strike("1", 2300);
    practice.advance(3300);
    await strike("1", 3950);
    results.push([practice.scorer.result(0), practice.scorer.result(1)]);
    if (input === serial) {
      fixture.stream.error(new Error("unplugged"));
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(practice.status, "lost");
      await input.connect();
      assert.equal(practice.status, "connected");
    }
    await input.disconnect();
    assert.equal(practice.status, "disconnected");
    practice.dispose();
  }
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[0][0]?.totals, { ...emptyTotals, onTime: 1, late: 1, extra: 1, missed: 1 });
  assert.deepEqual(results[0][1]?.totals, { ...emptyTotals, early: 1 });
  assert.equal(fixture.opens, 3);
  assert.equal(fixture.closes, 3);
});

test("scorer chooses the nearest unmatched event and accepts allowed late arrivals", () => {
  const scorer = new Scorer();
  scorer.add({ index: 0, pass: 0, time: 1, instrument: "kick" });
  scorer.add({ index: 1, pass: 0, time: 1.09, instrument: "kick" });
  scorer.advance(1.105);
  assert.equal(scorer.strike("kick", 1.075, { pass: 0, tick: 100, velocity: 90 }).latest.offsetMs, -15);
  assert.equal(scorer.strike("kick", 1.075, { pass: 0, tick: 100, velocity: 90 }).latest.offsetMs, 75);
  assert.equal(scorer.strike("snare", 1.075, { pass: 0, tick: 100, velocity: 90 }).latest.grade, "extra");
});

test("click calibration estimates a median correction from distinct beats", () => {
  const calibration = new Calibration();
  for (const beat of Array.from({ length: 8 }, (_, index) => index)) {
    calibration.strike(beat * calibrationBeatMs + (beat === 1 ? 140 : 42));
  }
  assert.deepEqual(calibration.result, { correction: 42, variation: 0 });
  assert.equal(calibration.complete(6000, 70), false);
  assert.equal(calibration.complete(7100, 70), true);
});

test("finishing waits for a delayed strike and leaves upcoming targets unevaluated", async () => {
  const input = new FakeInput();
  let now = 0;
  const clock = {
    scoringCutoff: undefined as number | undefined,
    audioTime: (ms: number) => ms / 1000,
    scoringPositionAt(time: number) {
      return time < (this.scoringCutoff ?? Infinity) ? { pass: 0, tick: time * 1000 } : undefined;
    },
    targets: [
      { index: 0, instrument: "kick", time: 0.8, pass: 0 },
      { index: 1, instrument: "kick", time: 1.05, pass: 0 },
      { index: 2, instrument: "kick", time: 1.15, pass: 0 },
    ] satisfies Target[],
  };
  const pad = new PadPractice(input, clock, { [controlKey(control("1"))]: "kick" }, () => {}, () => {}, () => now);
  await input.connect();
  clock.scoringCutoff = 1.1;
  assert.equal(pad.readyToReview(1100), false);
  now = 1156;
  input.hit({ control: control("1"), velocity: 82, onset: 1070 });
  input.hit({ control: control("1"), velocity: 81, onset: 1110 });
  now = 1180;
  pad.advance(now);
  assert.equal(pad.readyToReview(now), true);
  const review = pad.closeTake(false);
  assert.deepEqual(review.map(event => [event.targetIndex, event.grade]), [[1, "onTime"], [0, "missed"]]);
  input.hit({ control: control("1"), velocity: 80, onset: 1075 });
  assert.equal(review.length, 2);
  pad.dispose();
});
