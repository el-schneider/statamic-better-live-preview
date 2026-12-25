# Changelog

All notable changes to `statamic-better-live-preview` will be documented in this file.

## v0.4.0 - 2026-12-25

### Added

- Clicking text in a Bard field goes to the exact paragraph, heading, list item or quote: the form scrolls to it and puts the cursor there. Works in the pop-out window and with Bard fields inside sets.

### Changed

- Hovering Bard text in the preview outlines the paragraph under the pointer instead of the whole field.

### Fixed

- With **Follow focus** on, clicking in the preview no longer scrolls it away from the text you clicked.

## v0.3.0 - 2026-12-17

### Added

- Make any element clickable in Live Preview with one attribute: `{{ blp:members }}` in Antlers, `@blp('members')` in Blade, or `data-better-live-preview-field="members"` in headless frontends. Use it for fields that render no text, such as related entries, toggles or videos. The tag outputs nothing outside Live Preview. `{{ editable:members }}` and `{{ better_live_preview:members }}` work too.
- Table cells and list items map to their table and list fields.
- **Show in preview** works on every fieldtype the preview renders, including fieldtypes from other addons.

### Changed

- Images and links whose URL matches no field select their set. Before, they were assigned to one of the set's image or link fields by their position.

### Fixed

- Markers no longer change the rendered page in Live Preview: Markdown that ends in HTML, a table, a code block or a custom container no longer gets an empty paragraph or row, text ending in a line break no longer gets an extra `<br>`, and bold text at the end of a value no longer shows its asterisks.
- Sets whose text sits in a `<header>` or `<footer>` inside their section are clickable again.

## Unreleased

## [v0.2.0](https://github.com/el-schneider/statamic-better-live-preview/compare/v0.1.1...v0.2.0) - 2026-12-14

### Added

- Headless frontends: click-to-edit for sites that render content from the REST API, GraphQL or their own endpoints. Turn it on with `BETTER_LIVE_PREVIEW_HEADLESS=true`, or add the `better-live-preview` middleware to your own API routes. Responses without a Live Preview token stay clean.
- npm package [`@el-schneider/statamic-better-live-preview`](https://www.npmjs.com/package/@el-schneider/statamic-better-live-preview) with `enableLivePreview()` and `stegaClean()`. It works with React, Next.js, Vue, Nuxt and plain JavaScript, and leaves the page's DOM untouched, so hydration keeps working. Setup: https://github.com/el-schneider/statamic-better-live-preview#headless

## [v0.1.1](https://github.com/el-schneider/statamic-better-live-preview/compare/v0.1.0...v0.1.1) - 2026-12-13

### Fixed

- Toggling **Inspect** off in the Live Preview toolbar disables hover outlines, pointer styles, and click interception immediately, including on `refresh: false` hot-reload targets and pop-out windows.
- Toggling **Inspect** on activates the overlay on `refresh: false` targets even when toggled while a preview request is loading or after navigating inside the preview frame.
- Entries without replicator, Bard, or grid sets encode empty `sets` as a JSON object so the overlay initializes on entries without sets.

## v0.1.0 - 2026-12-12

Initial release for Statamic 6.

### Added

- Click text, images, links and blocks in Live Preview to open their field in the Control Panel, with hover outlines and blueprint breadcrumb labels. No template changes.
- Hold Alt (⌥) to select the surrounding set instead of an individual field.
- Reverse highlighting when hovering a field in the form, **Show in preview** action on fields and sets, and support for the pop-out preview window.
- **Inspect** and **Follow focus** switches in the Live Preview toolbar, remembered per browser.
- Config (`config/statamic/better-live-preview.php`) for toggling the addon, ignoring field handles with wildcards, and styling the outline (also overridable via CSS custom properties).
- Zero production footprint: runs only on Live Preview requests, strips invisible markers from non-HTML responses, and leaves static caches and API/GraphQL responses untouched.
