# Better Live Preview

Statamic 6 addon: click anything in Live Preview to jump to its field in the Control Panel, and back, without template changes. It encodes field paths as invisible stega markers into the previewed entry's text, and an overlay in the preview maps the rendered page back to fields.

## Development Commands

Install Composer dependencies before npm dependencies: `@statamic/cms` is a file dependency on `vendor/statamic/cms`.

```bash
composer ci:check   # everything CI checks: npm run check, types:check, npm test, then composer check
composer check      # PHP gate: lint:check (pun format + lint), types:check (pun analyse), test (pest)
composer lint       # pun format, pun lint --fix
npm run check:fix   # oxfmt + oxlint through Vite+
npm test            # vitest through Vite+
npm run build       # rebuild resources/dist; commit it
```

- PHP: [Pun](https://punphp.com) formats (Pint's Laravel preset), lints and analyses (Larastan level 8 rules) from `pun.toml`. It comes from Composer (`shipfastlabs/pun`, pinned) and downloads its checksummed binary on first run.
- JS: Vite+ (`vp`) builds, formats, lints and tests; `vue-tsc` checks types.
- `ci:check` needs Node next to PHP. If your `composer` runs in a container without Node, run it with a Composer installed on the host.

## Contributing

- Keep PRs small and focused. Do not touch unrelated files.
- Describe what you verified and how. Verify UI changes in a real browser with the addon installed in a Statamic app, in Live Preview and in the pop-out window.
- Comments explain why, not what changed. History belongs in commits and changelogs.
- Simple by default: a fresh install needs no config and no template changes. New options go into the config file with their documentation as comments there, not into the README.
- No new dependencies without discussion.

## Manual Testing

Sandboxes and credentials belong in an untracked `AGENTS.local.md` in this directory or a parent. Read it before running the addon in a Statamic app; keep machine-specific details out of shared instructions.

## Off-Limits Files

- `resources/dist/` is generated; do not edit it by hand. Frontend changes include the rebuilt assets (`npm run build`); CI rebuilds and fails if they differ.
- `CHANGELOG.md` is maintainer-owned; the release workflow writes it from the release notes.
- Do not edit `vendor/` or lock files unless dependencies change.

## Project Invariants

- Zero production footprint: nothing is encoded, injected or rendered outside Live Preview requests on `statamic.web` routes. Static caches, `{{ cache }}`, REST and GraphQL stay clean.
- Markers live only in a clone of the previewed item and are never saved. A save after previewing must leave content files without zero-width characters.
- Never encode values that templates use as URLs, slugs, dates, numbers or option keys; only free text (text, textarea, markdown, Bard text).
- The overlay builds its DOM with DOM methods and constructed stylesheets, never `innerHTML`, and validates its config (colours, offset, map shape) before use.
- `postMessage` in both directions checks the source window, the origin and the message shape (`Object.hasOwn`, no prototype keys); the overlay only answers the origin that initialised it.
- Outline config values are validated server-side; anything that could inject CSS falls back to the default.

## Gotchas

- `resources/js/overlay.ts` runs in the Live Preview page and is inlined into it by `InjectOverlay`. It must not import any runtime module that `cp.ts` imports too: Rolldown would split a shared chunk and the inlined module would import a file that is not there. Share types only (`types.ts`).
- The committed build embeds the export list of `@statamic/cms`, which changes between Statamic versions. Build with the lowest dependencies, as CI does: `composer update --prefer-lowest && npm run build`, then `composer update`.
- Composer refuses Statamic versions with security advisories, so `--prefer-lowest` resolves to the oldest release without one, not to the constraint's floor.
- With the array cache (tests) or Octane, `Cache::get()` hands out the cached Live Preview item itself. `LivePreview::item()` encodes a clone, or every reload would append another payload.
- The token handler runs for API and GraphQL requests too. Encoding is limited to routes with the `statamic.web` middleware; headless frontends get clean JSON.
- Core's field ids are `field_<container>_<path>` since 6.40 and `field_<path>` before; `cp.ts` tries both. Inputs have their own `[data-ui-input-group]`; the field root is the one with a `[data-ui-field-header]` child (`FIELD` in `cp.ts`).
- Core reads field actions in a computed without tracking `$fieldActions` itself. Register them in `booting`; their `visible` callbacks read the reactive `store.ts`, which is what makes them appear once a preview reports its paths.
- Sites animate `style` and `class` attributes on every frame. The overlay's MutationObserver watches only payload and URL attributes and rescans after the page settles; Measure with a pointer sweep and long-task observer before changing the hit-testing path.
- Bard sets don't register with `Statamic.$reveal`; `cp.ts` opens collapsed ones through their header button.
- Replicator and grid rows carry `_id` in the publish form and `id` when processed; Bard sets `attrs.id` in both. Preview paths use these ids, so they survive reordering.
- In tests the Stache keeps a substituted Live Preview item for the rest of the test; separate requests in production start fresh.
