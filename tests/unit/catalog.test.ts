import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCatalog } from "../../lib/catalog/catalog";

const piece = {
  version: 1,
  id: "new-piece",
  title: "New piece",
  categories: ["practice", "basics"],
  bpm: 90,
  ppqn: 120,
  timeSignature: [3, 8],
  patterns: { groove: [[0, "kick", 100], [120, "snare", 75]] },
  bars: ["groove", [], [[15, "hihat", 60]], "groove"],
  sections: { 3: { name: "Ending", bars: 2 } },
};

test("catalog discovers pieces in filename order and expands local ticks and section starts", t => {
  const directory = mkdtempSync(join(tmpdir(), "bata2-catalog-"));
  t.after(() => rmSync(directory, { recursive: true }));
  writeFileSync(join(directory, "02-second.json"), JSON.stringify({ ...piece, id: "second-piece" }));
  writeFileSync(join(directory, "01-first.json"), JSON.stringify(piece));
  writeFileSync(join(directory, "README.md"), "Authoring notes");

  const songs = loadCatalog(directory);
  assert.deepEqual(songs.map(song => song.id), ["new-piece", "second-piece"]);
  const [first] = songs;
  assert.deepEqual(first.categories, piece.categories);
  assert.equal(first.bars, 4);
  assert.deepEqual(first.hits.map(({ tick, instrument, velocity }) => [tick, instrument, velocity]), [
    [0, "kick", 100], [120, "snare", 75], [375, "hihat", 60], [540, "kick", 100], [660, "snare", 75],
  ]);
  assert.equal(first.sections?.[2]?.name, "Ending");
  assert.equal(first.sections?.[3], undefined);

  writeFileSync(join(directory, "03-duplicate.json"), JSON.stringify(piece));
  assert.throws(() => loadCatalog(directory), /03-duplicate\.json: Duplicate song ID "new-piece" \(also in 01-first\.json\)/);
});

test("invalid piece data names the source file and offending field", t => {
  const directory = mkdtempSync(join(tmpdir(), "bata2-catalog-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const file = join(directory, "invalid.json");
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ categories: "songs" }, /categories/],
    [{ categories: ["unknown"] }, /categories/],
    [{ categories: ["practice", "practice"] }, /categories/],
    [{ version: 2 }, /version/],
    [{ id: "free" }, /reserved/],
    [{ id: "always-on-the-run" }, /reserved/],
    [{ id: "../bad" }, /URL slug/],
    [{ title: " " }, /title/],
    [{ bpm: 60.5 }, /bpm/],
    [{ timeSignature: [3, 3] }, /denominator/],
    [{ timeSignature: [3, 8], ppqn: 3 }, /Measure length/],
    [{ bars: ["missing"] }, /unknown pattern/],
    [{ bars: [[[180, "snare", 100]]] }, /bars\[1\]\[0\] tick/],
    [{ bars: [[[1, "kick", 100], [0, "kick", 100]]] }, /out of order/],
    [{ bars: [[[-1, "kick", 100]]] }, /tick/],
    [{ bars: [[[0, "tom", 100]]] }, /instrument/],
    [{ bars: [[[0, "kick", 128]]] }, /velocity/],
    [{ sections: { 5: { name: "Ending", bars: 1 } } }, /sections\.5 bar/],
    [{ sections: { 4: { name: "Ending", bars: 2 } } }, /sections\.4\.bars/],
    [{ ppqnn: 120 }, /unknown field/],
  ];
  for (const [invalid, message] of cases) {
    writeFileSync(file, JSON.stringify({ ...piece, ...invalid }));
    assert.throws(() => loadCatalog(directory), new RegExp(`invalid\\.json: .*${message.source}`));
  }

  writeFileSync(file, "{");
  assert.throws(() => loadCatalog(directory), /invalid\.json:/);
});
