import assert from "node:assert/strict";
import { test } from "node:test";
import { FreeTake } from "../lib/free-take";

test("free notes round to sixteenths and concurrent instruments retain separate voices", () => {
  const take = new FreeTake();
  take.strike({ pass: 0, tick: 440 }, "kick", 77);
  take.strike({ pass: 0, tick: 451 }, "snare", 93);
  take.strike({ pass: 0, tick: 403 }, "kick", 88);
  take.strike({ pass: 0, tick: 420 }, "kick", 80);
  const [bar] = take.measures();
  assert.deepEqual(bar.kick.map(hit => [hit.tick, hit.velocity]), [[420, 77], [420, 88], [420, 80]]);
  assert.deepEqual(bar.snare, [{ tick: 420, instrument: "snare", velocity: 93 }]);
  assert.deepEqual(bar.hihat, []);
});

test("silent clock cycles reuse the blank bar and an anticipated downbeat goes in the next bar", () => {
  const take = new FreeTake();
  assert.equal(take.measures(3).length, 1);
  take.strike({ pass: 3, tick: 1680 }, "snare", 85);
  take.strike({ pass: 3, tick: 6670 }, "hihat", 98);
  assert.equal(take.measures(3).length, 1);
  assert.equal(take.measures(4).length, 2);
  assert.equal(take.measures(5).length, 3);
  assert.equal(take.measures(6).length, 3);
  const [first, second] = take.measures();
  assert.equal(first.snare[0].tick, 1680);
  assert.equal(second.hihat[0].tick, 0);
  take.clear();
  assert.deepEqual(take.measures(), [{ kick: [], snare: [], hihat: [] }]);
});
