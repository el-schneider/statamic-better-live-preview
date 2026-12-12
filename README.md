# ![Better Live Preview](docs/blp_banner.png)

> Click anything in Statamic's Live Preview to jump to its field in the Control Panel, and back. Works with your existing templates: no tags, no attributes, no template changes.

![Click a heading in Live Preview to focus its field in the Control Panel.](docs/demo.gif)

## Installation

```bash
composer require el-schneider/statamic-better-live-preview
```

That's it. Open any entry or term and start Live Preview.

## Features

- **Click to field**: hover any text, image or block to see its blueprint path (`Page builder › Hero › Heading`), and click to switch tabs, expand the set, scroll to the field and focus it.
- **Sets, images and relations**: matches text fields, images (including Glide URLs), links to entries and terms, and the surrounding set. Hold Alt (⌥) to select the set instead of the field.
- **Show in preview**: hover a field in the form to outline it in the preview, or use **Show in preview** on any field or set to scroll the preview to it. Works in the pop-out window too.
- **Follow focus**: optional toolbar toggle that scrolls the preview to whichever field you are editing.
- **Inspect switch**: turn click-to-edit on or off from the Live Preview toolbar, remembered per browser.
- **Configurable outline**: change the outline colour, label colour, halo and offset in the config file or via CSS custom properties.
- **Zero production footprint**: runs only on Live Preview requests. Nothing is saved to your content, static caches stay untouched, and API/GraphQL responses stay clean.

## Configuration

Publish the config only when you need to turn the addon off, exclude field handles or style the outline:

```bash
php artisan vendor:publish --tag=better-live-preview-config
```

The comments in `config/statamic/better-live-preview.php` document each option, ignored handles and CSS overrides.

Headless setups: on the roadmap.

## Requirements

- PHP 8.3+
- Statamic 6.14+

## License

MIT
