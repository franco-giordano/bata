# Translation catalogs

Edit `es.json` for Argentine Spanish and `en.json` for English. Use the same keys and ICU argument names in both files. This includes number arguments such as `{bar, number}`, plural arguments such as `{count, plural, one {# bar} other {# bars}}`, and tags such as `<strong>…</strong>` used for emphasis.

Run `npm test` to validate the catalogs. Changes publish with the normal GitHub Pages build.
