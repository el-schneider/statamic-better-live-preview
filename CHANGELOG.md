# Changelog

All notable changes to `statamic-better-live-preview` will be documented in this file.

## Unreleased

## v0.1.0 - 2026-12-12

Initial release for Statamic 6.

### Added

- Click text, images, links and blocks in Live Preview to open their field in the Control Panel, with hover outlines and blueprint breadcrumb labels. No template changes.
- Hold Alt (⌥) to select the surrounding set instead of an individual field.
- Reverse highlighting when hovering a field in the form, **Show in preview** action on fields and sets, and support for the pop-out preview window.
- **Inspect** and **Follow focus** switches in the Live Preview toolbar, remembered per browser.
- Config (`config/statamic/better-live-preview.php`) for toggling the addon, ignoring field handles with wildcards, and styling the outline (also overridable via CSS custom properties).
- Zero production footprint: runs only on Live Preview requests, strips invisible markers from non-HTML responses, and leaves static caches and API/GraphQL responses untouched.
