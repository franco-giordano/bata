# Song catalog

Add one `.json` file per piece in this folder. The build reads files in filename order, so a numeric prefix can control the library order. The `id` sets the practice URL and should stay stable after publication.

```json
{
  "version": 1,
  "id": "quarter-note-groove",
  "title": "Quarter-note groove",
  "categories": ["practice", "basics"],
  "bpm": 80,
  "ppqn": 1680,
  "timeSignature": [4, 4],
  "patterns": {
    "groove": [[0, "kick", 90], [1680, "snare", 89]]
  },
  "bars": ["groove", "groove", [[0, "hihat", 80]], []],
  "sections": {
    "1": { "name": "Groove", "bars": 4 }
  }
}
```

| Field | Version 1 |
| --- | --- |
| `version` | The number `1`. |
| `id`, `title`, `artist` | Use a unique lowercase ID of letters and numbers separated by hyphens. `free` and `always-on-the-run` are reserved. Provide a nonblank title. Artist is optional. |
| `categories` | Optional list of unique tags from `songs`, `practice`, `warmup`, and `basics`. A piece appears under each assigned tag and once under All. Translate new tags under `categories` in both catalogs and add them to `songCategories`. |
| `bpm` | Whole-number tempo from 30 to 240. |
| `ppqn`, `timeSignature` | Positive integer ticks per quarter note and a `[numerator, denominator]` pair. The numerator is a positive integer and the denominator is 1, 2, 4, 8, or 16. Each bar must have an exact integer length of `ppqn × 4 × numerator ÷ denominator` ticks. |
| `bars`, `patterns` | List at least one bar. A bar can contain an inline array of hits, a name from the optional `patterns` object, or an empty array for a rest. Each pattern defines one bar of hits. |
| Hits | Each hit is `[tick, instrument, velocity]`. The tick starts at zero within its bar and must precede the next bar. List hits in ascending tick order. Simultaneous hits may share a tick. Use `hihat`, `snare`, or `kick` and an integer MIDI velocity from 1 to 127. |
| `sections` | Optional object keyed by each section’s one-based starting bar. A section has a name, a positive bar count that fits in the piece, and an optional translation ID. Section names appear at the start of each section and in that measure’s accessible description. |

The title and section name act as display defaults. To translate them, add `songs.<id>` and, when using a section translation ID, `sections.<id>` to both [message catalogs](../messages/README.md).

Run `npm test` and `npm run build` to validate the catalog and export the practice pages to `out/`. Validation reports the source filename. The offline worker includes the exported pages automatically.

A future [MusicXML importer](https://www.w3.org/2021/06/musicxml40/) can convert percussion measures and divisions into these files or into the [Song model](../lib/music/song.ts). Video and synchronization metadata can be added with a future format version when playback supports them.
