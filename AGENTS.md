# AGENTS.md

## Development commands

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
- On Lerd hosts `composer` runs inside a container without Node; run `ci:check` with the host's Composer (`/usr/bin/composer ci:check`).

## Contributing

- Keep changes small and focused. Comments say why, not what changed.
- Verify UI changes in a real browser with the addon installed in a Statamic app (see `AGENTS.local.md` for the sandbox).
- No new dependencies without discussion.
- `CHANGELOG.md` is maintainer-owned; `resources/dist/` is generated (CI rebuilds it and fails on a difference).

## Landmines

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
