<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Repository layout

- `app/` holds Next.js routes and the global stylesheet. `components/` holds the React interface.
- `lib/music/` defines the song model and rhythm rules. `lib/catalog/` validates the [song files](songs/README.md) during static export and supplies the library and practice routes.
- `lib/practice/` handles recording, scoring, and take reports. `lib/audio/` owns the transport and Web Audio. `lib/notation/` renders scores with VexFlow. `lib/devices/` handles MIDI input, mapping, and calibration.
- [`messages/`](messages/README.md) contains the English and Argentine Spanish catalogs. Keep their keys and ICU arguments in sync. [`firmware/`](firmware/) contains the Arduino sketch, and `public/sounds/` contains the samples served at `/sounds/` under the configured base path.

## Project language

Write project content in English first, including documentation and GitHub issues. Draft user-facing text in English and provide an Argentine Spanish (`es-AR`) translation in the same change. Use the [message catalogs](messages/README.md) for app copy, including labels, help text, and accessibility text.

## Verification

Run `npm run typecheck` and `npm test`. Unit tests live in `tests/unit/`. If the sandbox blocks the `tsx` CLI's local IPC, run `node --import tsx --test tests/unit/*.test.ts`.

For changes to routes, assets, playback, or interaction, run `npm run build` followed by `npm run test:browser`. The browser suite in `tests/browser/` serves the static `out/` folder. When checking a subpath, use the same `NEXT_PUBLIC_BASE_PATH` for both commands. See [DESIGN.md](DESIGN.md) for score and interaction conventions.
