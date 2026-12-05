import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../lib/catalog";
import { emptyTotals, Scorer } from "../lib/scoring";
import { buildTake, liveMarks } from "../lib/take";

test("a take records target, performed timing and velocity across the loop", () => {
  const song = catalog[0];
  const scorer = new Scorer();
  const kick = song.hits.findIndex(hit => hit.instrument === "kick");
  const snare = song.hits.findIndex(hit => hit.instrument === "snare");
  scorer.add({ time: 4, instrument: "kick", pass: 1, index: kick });
  scorer.add({ time: 4.75, instrument: "snare", pass: 1, index: snare });
  scorer.strike("kick", 3.95, { pass: 0, tick: 107409.5, velocity: 55 });
  scorer.strike("snare", 4.81, { pass: 1, tick: 1814.4, velocity: 82 });
  scorer.strike("kick", 4.35, { pass: 1, tick: 784.25, velocity: 73 });
  scorer.add({ time: 5.5, instrument: "kick", pass: 1, index: song.hits.findIndex(hit => hit.tick === 3360 && hit.instrument === "kick") });
  scorer.advance(5.7);

  const feedback = scorer.feedback(1);
  assert.deepEqual(liveMarks(song, feedback).map(mark => [mark.tick, mark.grade]), [
    [0, "early"], [1680, "late"], [784.25, "extra"], [3360, "missed"],
  ]);
  const [pass] = buildTake(song, scorer.take(), { pass: 1, tick: 4000 });
  assert.equal(pass.pass, 1);
  assert.deepEqual(pass.totals, { ...emptyTotals, early: 1, late: 1, missed: 1, extra: 1 });
  assert.equal(pass.bars.length, 1);
  const [early, extra, late, missed] = pass.bars[0].events;
  assert.deepEqual(early.feedback.played, { pass: 0, tick: 107409.5, velocity: 55 });
  assert.deepEqual([early.writtenTick, late.writtenTick, extra.writtenTick, missed.writtenTick], [0, 1680, 840, undefined]);
  assert.deepEqual([early.feedback.offsetMs, late.feedback.offsetMs], [-50, 60]);
});

test("an extra near the end of a bar stays in that bar on the written sheet", () => {
  const song = catalog[0];
  const [pass] = buildTake(song, [{
    pass: 0, instrument: "kick", grade: "extra", played: { pass: 0, tick: 6719.9, velocity: 90 },
  }], { pass: 0, tick: 8300 });
  assert.equal(pass.bars[0].events[0].writtenTick, 6300);
  assert.equal(pass.bars[1].events.length, 0);
});
