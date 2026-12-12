# Better Live Preview

Click any text, image or block in Statamic's Live Preview to jump to its field in the Control Panel. Works with your existing templates: no tags, no attributes, no template changes.

- Hover shows which field renders an element, with its place in the blueprint (`Page builder › Hero › Heading`).
- Click opens the field: switches the tab, expands the replicator or Bard set, scrolls it into view and focuses the input.
- Hover a field in the form and the preview outlines what it renders. **Show in preview** (the eye in a field's header, or a set's menu) scrolls the preview to it.
- **Follow focus** in the toolbar scrolls the preview to whatever field you are editing. Off by default.
- Hold Alt (⌥) to select the set around an element instead of the field.
- Works in the pop-out preview window.

Statamic 6, PHP 8.3+.

## Installation

```bash
composer require el-schneider/statamic-better-live-preview
```

That's it. Open an entry, start Live Preview and use **Inspect** in the toolbar to switch it on or off. The setting is remembered per browser.

## How it works

During Live Preview only, the addon appends invisible markers to free text (text, textarea, markdown and Bard fields) of the entry or term being previewed. Each marker holds the field's path, written with zero-width characters in the format of [@vercel/stega](https://www.npmjs.com/package/@vercel/stega). A small script in the preview page reads and removes them, so the DOM is clean again before anyone sees it.

Elements without text are matched too:

- Images map to assets fields through their URL, including Glide URLs.
- Links map to entries, terms and link fields inside the same set.
- Everything else inside a set (a wrapper, a background image, a button) maps to the set.

The markers exist only in the response of a Live Preview request:

- They are added to the previewed item after core reads it from the Live Preview cache, on that request's copy. Nothing is saved, nothing reaches static caching (core never caches token requests) and REST or GraphQL responses stay clean.
- Only editors who may edit the item can start Live Preview, and the preview token is the only way to see the markers.

## Configuration

Publish the config file to change the defaults:

```bash
php artisan vendor:publish --tag=better-live-preview-config
```

```php
// config/statamic/better-live-preview.php

return [
    // Switch it off for everyone.
    'enabled' => env('BETTER_LIVE_PREVIEW_ENABLED', true),

    // Fields whose text never gets a marker. Wildcards allowed.
    'ignore_handles' => ['slug', 'id', '*_id', 'anchor', '*_url', 'seo_*', 'meta_*', /* ... */],

    // The outline in the preview. Pick a colour that stands out on your design.
    'outline' => [
        'color' => '#2563eb',
        'label_color' => '#ffffff',
        'halo_color' => null,   // a thin second line around the outline, e.g. '#ffffff'
        'offset' => 3,          // gap between element and outline, in pixels (0–12)
    ],
];
```

Colours are hex values, colour names or CSS colour functions such as `oklch(0.6 0.2 260)`; anything else falls back to the default. A site's own CSS can override them as well:

```css
better-live-preview {
    --better-live-preview-color: #e11d48;
    --better-live-preview-label-color: #fff;
    --better-live-preview-halo-color: #fff;
    --better-live-preview-offset: 4px;
}
```

Values that read as data never get a marker: numbers, dates, URLs, e-mail addresses and paths. Text fields with an `input_type` other than `text` are skipped as well.

## Templates that need care

A marker adds a few hundred invisible characters to a value. That changes what some template code sees during Live Preview:

- Comparisons: `{{ if title == 'Home' }}` is false. Compare handles, slugs or select values instead, or add the field to `ignore_handles`.
- Counting: `length`, `safe_truncate`, `word_count` and similar modifiers count the marker. `truncate` cuts it off (the text is right, the field just isn't clickable).
- Values used as identifiers: `slugify` and `ascii` drop the marker, but `md5`, `urlencode` and `entities` keep it in some form.
- Text in `<head>` (titles, meta tags, JSON-LD) is cleaned by the script and never clickable.

The published site is never affected.

## Limitations

- Fields that render without text, image or link (an icon chosen in a select, a colour) map to their set at best.
- Globals and navigation have no Live Preview in Statamic, so their fields can't be clicked.
- Content rendered by JavaScript after the page loads is picked up as long as it keeps the markers.

## License

MIT
