import assert from "node:assert/strict";
import { test } from "node:test";
import { Calibration, calibrationBeatMs } from "../../lib/devices/calibration";
import { MIDI_PROFILE, controlKey, midiControl, midiControlParts, type Control, type InputHit, type InputStatus, type PadInput } from "../../lib/devices/input";
import { PadPractice } from "../../lib/practice/pad-practice";
import { PadSession, assignmentStorageKey, isInstrument, readSettings } from "../../lib/devices/pad-session";
import { emptyTotals, Scorer, type Target } from "../../lib/practice/scoring";
const control = (note: number) => midiControl("Kit", 9, note);

class FakeInput implements PadInput {
  readonly profile = MIDI_PROFILE;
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
  hasControl(control: Control) { return midiControlParts(control)?.deviceId === "Kit"; }
  hit(hit: InputHit) { this.listener?.hit(hit); }
}

test("learned MIDI pads can be remapped, saved and scored with calibration", async () => {
  const input = new FakeInput();
  let now = 0;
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
  const otherKit = controlKey(midiControl("Other kit", 9, 36));
  persist({ [otherKit]: "hihat" });
  const setupSession = () => new PadSession(input, readSettings(storage, assignmentStorageKey, isInstrument), 0, persist);
  let session = setupSession();
  const setup = () => new PadPractice(session, clock, () => {}, () => now);
  let practice = setup();
  await input.connect();
  assert.equal(practice.canScore, false);
  const strike = (note: number, onset: number, jitter = 0) => {
    now = onset + jitter;
    input.hit({ control: control(note), velocity: 127, onset });
  };

  strike(36, 800);
  assert.deepEqual(session.lastHit?.control, control(36));
  assert.equal(practice.scorer.result(0), undefined);
  session.setLearning("snare");
  strike(36, 900);
  assert.equal(session.assignments[controlKey(control(36))], "snare");
  session.setLearning("kick");
  strike(36, 1000);
  session.setLearning("snare");
  strike(38, 1100);
  assert.equal(practice.scorer.result(0), undefined);
  practice.dispose();
  assert.equal(input.status, "connected");
  session.dispose();
  session = setupSession();

  practice = setup();
  await input.connect();
  assert.equal(session.assignments[controlKey(control(36))], "kick");
  assert.equal(session.assignments[otherKit], "hihat");
  session.setCorrection(10);
  strike(36, 2010);
  strike(38, 2055, 12);
  strike(36, 2300);
  practice.advance(3300);
  strike(36, 3950);
  assert.deepEqual(practice.scorer.result(0)?.totals, { ...emptyTotals, onTime: 1, late: 1, extra: 1, missed: 1 });
  assert.deepEqual(practice.scorer.result(1)?.totals, { ...emptyTotals, early: 1 });
  practice.dispose();
  session.dispose();
  assert.equal(input.status, "disconnected");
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
  const session = new PadSession(input, { [controlKey(control(36))]: "kick" }, 0);
  const pad = new PadPractice(session, clock, () => {}, () => now);
  await input.connect();
  clock.scoringCutoff = 1.1;
  assert.equal(pad.readyToReview(1100), false);
  now = 1156;
  input.hit({ control: control(36), velocity: 82, onset: 1070 });
  input.hit({ control: control(36), velocity: 81, onset: 1110 });
  now = 1180;
  pad.advance(now);
  assert.equal(pad.readyToReview(now), true);
  const review = pad.closeTake(false);
  assert.deepEqual(review.map(event => [event.targetIndex, event.grade]), [[1, "onTime"], [0, "missed"]]);
  input.hit({ control: control(36), velocity: 80, onset: 1075 });
  assert.equal(review.length, 2);
  pad.dispose();
  session.dispose();
});
