# AGENTS.md

## Workflow

- Run `composer install` before `npm ci` (`@statamic/cms` is a file dependency on `vendor/`). `composer ci:check` runs everything CI runs and needs Node next to PHP.
- `resources/dist/` is generated and committed; CI fails if it differs from a fresh build. `CHANGELOG.md` is written by the release workflow.
- Sandboxes are machine-specific and live in an untracked `AGENTS.local.md` here or in a parent directory.

## Invariants

- No footprint outside Live Preview requests: static caches, `{{ cache }}`, REST and GraphQL stay clean. API responses get markers only with a Live Preview token and the `headless` option or the `better-live-preview` route middleware.
- Markers live only in a clone of the previewed item and are never saved.
- Encode free text only (text, textarea, markdown, Bard text), never values templates use as URLs, slugs, dates, numbers or option keys.
- The overlay never uses `innerHTML`; it validates its config before use. `postMessage` checks source window, origin and message shape in both directions.
- Simple by default: a fresh install needs no config and no template changes. Options are documented as comments in the config file.

## Gotchas

- `resources/js/overlay-inline.ts` (with `overlay.ts`) runs in the Live Preview page and is inlined into it by `InjectOverlay`. It must not import any runtime module that `cp.ts` imports too: Rolldown would split a shared chunk and the inlined module would import a file that is not there. Share types only (`types.ts`).
- The committed build embeds the export list of `@statamic/cms`, which changes between Statamic versions. Build with the lowest dependencies, as CI does: `composer update --prefer-lowest && npm run build`, then `composer update`.
- Composer refuses Statamic versions with security advisories, so `--prefer-lowest` resolves to the oldest release without one, not to the constraint's floor.
- With the array cache (tests) or Octane, `Cache::get()` hands out the cached Live Preview item itself. `LivePreview::item()` encodes a clone, or every reload would append another payload.
- The token handler runs for API and GraphQL requests too. Encoding is limited to `statamic.web` routes unless `headless` is on or the route has the `better-live-preview` middleware.
- Core's field ids are `field_<container>_<path>` since 6.40 and `field_<path>` before; `cp.ts` tries both. Inputs have their own `[data-ui-input-group]`; the field root is the one with a `[data-ui-field-header]` child (`FIELD` in `cp.ts`).
- Core reads field actions in a computed without tracking `$fieldActions` itself. Register them in `booting`; their `visible` callbacks read the reactive `store.ts`, which is what makes them appear once a preview reports its paths.
- Sites animate `style` and `class` attributes on every frame. The overlay's MutationObserver watches only payload and URL attributes and rescans after the page settles; Measure with a pointer sweep and long-task observer before changing the hit-testing path.
- Bard sets don't register with `Statamic.$reveal`; `cp.ts` opens collapsed ones through their header button.
- Bard markers carry the block's position. `PreviewEncoder` and `bard.ts` must count alike: both skip empty paragraphs and headings, which `remove_empty_nodes` drops before the preview gets the value.
- Replicator and grid rows carry `_id` in the publish form and `id` when processed; Bard sets `attrs.id` in both. Preview paths use these ids, so they survive reordering.
- In tests the Stache keeps a substituted Live Preview item for the rest of the test; separate requests in production start fresh.
