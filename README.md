# Bata

Bata is a browser-based drum practice app with interactive percussion scores, guided playback, and Web MIDI pad scoring. Free practice transcribes MIDI hits into editable notation. The installable app supports offline practice after the first online load finishes caching the library, scores, and sounds.

## Run locally

Use Node.js 24, as in GitHub Actions.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Guided playback works without a pad. For scoring and free recording, use a browser with Web MIDI support and assign a connected MIDI note to a drum in the **MIDI** panel. The repository includes an [Arduino Uno R3 sketch](firmware/bata2-arduino/bata2-arduino.ino).

## Add music

Add a JSON file in [songs/](songs/README.md) to give a piece its own practice URL. Edit [messages/](messages/README.md) for English and Argentine Spanish translations. Shared code is organized under [lib/](lib/) by catalog, music, practice, audio, notation, and device integration.

## Verify and build

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The build writes the site and offline worker to `out/`. For subdirectory hosting, set `NEXT_PUBLIC_BASE_PATH` to the same value for the build and browser tests, such as `/bata`. The [GitHub Pages workflow](.github/workflows/pages.yml) builds pull requests and publishes from `main`.

See [DESIGN.md](DESIGN.md) for the interface and [FEATURE_COMPARISON.md](FEATURE_COMPARISON.md) for differences from the earlier Bata app.
