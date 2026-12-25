# Better Live Preview

Click any element in Statamic's Live Preview to jump to its field in the Control Panel, and back.

![Click a heading in Live Preview to focus its field in the Control Panel.](docs/demo.gif)

## Installation

```bash
composer require el-schneider/statamic-better-live-preview
```

Start Live Preview on any entry or term. Text, images and links work without template changes.

## Features

- Click text, images or links in the preview to focus their field.
- Click Bard text to place the cursor in that exact block.
- Hold Alt (Option) to select the surrounding set.
- Hover a field to highlight it in the preview.
- Use "Show in preview" to scroll to any field or set.
- Toggle "Inspect" or "Follow focus" in the Live Preview toolbar.

It runs only in Live Preview, saves nothing, and has no effect on the live site.

## Making other elements clickable

Add the field attribute to fields without text of their own (relations, toggles, embeds):

```antlers
<ul class="team"{{ blp:members }}>{{ members }}<li>...</li>{{ /members }}</ul>
```

```blade
<ul class="team" @blp('members')>
```

See [docs/field-attribute.md](docs/field-attribute.md) for aliases, paths inside sets and pitfalls.

## Configuration

Publish [config/statamic/better-live-preview.php](config/statamic/better-live-preview.php) to disable the addon, ignore field handles or style the outline:

```bash
php artisan vendor:publish --tag=better-live-preview-config
```

## Headless

Set `BETTER_LIVE_PREVIEW_HEADLESS=true` in `.env` and install `@el-schneider/statamic-better-live-preview` in your frontend:

```js
import { enableLivePreview } from '@el-schneider/statamic-better-live-preview';

enableLivePreview({ cpOrigin: 'https://cms.example.com' });
```

See [docs/headless.md](docs/headless.md) for tokens, React, Next.js, Nuxt and `stegaClean()`.

## Requirements

PHP 8.3+, Statamic 6.14+.

## License

MIT
