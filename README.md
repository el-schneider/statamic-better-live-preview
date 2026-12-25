# Better Live Preview

> Click anything in Statamic's Live Preview to jump to its field in the Control Panel, and back.

Text, images and links work with your templates as they are. The addon hides each text field's path in the text itself and matches images and links by their exact URL. Everything else (a grid of related entries, a toggle that changes a layout, a video player) becomes clickable with one attribute where you want it. The addon never guesses a field, and nothing changes outside Live Preview.

![Click a heading in Live Preview to focus its field in the Control Panel.](docs/demo.gif)

## Installation

```bash
composer require el-schneider/statamic-better-live-preview
```

That's it. Open any entry or term and start Live Preview.

## Features

- **Click to field**: hover any text, image or block to see its blueprint path (`Page builder › Hero › Heading`), and click to switch tabs, expand the set, scroll to the field and focus it.
- **Straight to the paragraph in Bard**: a click on a paragraph, heading, list item or quote puts the cursor in that block, however long the text is.
- **No template changes for text, images and links**: text, Markdown, Bard, table cells and list items carry their field path. Images (including Glide URLs) and links to entries and terms map by their exact URL. Anything else in a set selects the set. Hold Alt (⌥) to select the set instead of the field.
- **One attribute for everything else**: [mark any element](#making-other-elements-clickable) with its field handle, for fields that render no text, such as related entries, toggles or videos.
- **Show in preview**: hover a field in the form to outline it in the preview, or use **Show in preview** on any field or set the preview renders to scroll the preview to it. Works in the pop-out window too.
- **Follow focus**: optional toolbar toggle that scrolls the preview to whichever field you are editing.
- **Inspect switch**: turn click-to-edit on or off from the Live Preview toolbar, remembered per browser.
- **Configurable outline**: change the outline colour, label colour, halo and offset in the config file or via CSS custom properties.
- **Zero production footprint**: runs only on Live Preview requests. Nothing is saved to your content, static caches stay untouched, and API/GraphQL responses stay clean unless you turn on [headless](#headless) mode.
- **Headless frontends**: the same click-to-edit for React, Next.js, Vue, Nuxt or plain JavaScript frontends that render content from the REST API or GraphQL.

## Making other elements clickable

Fields that render no text of their own, or images and links whose URL the addon can't match, map once you name their field:

```antlers
<ul class="team"{{ blp:members }}>{{ members }}<li>…</li>{{ /members }}</ul>
```

The tag outputs ` data-better-live-preview-field="members"` during Live Preview and nothing anywhere else. `{{ editable:members }}` and `{{ better_live_preview:members }}` do the same; `blp` and `editable` stay with any tag of that name your site or another addon already has. For a handle computed in the template: `{{ blp :handle="…" }}`. Blade has the same as a directive:

```blade
<ul class="team" @blp('members')>
```

The literal attribute works too, and it is how [headless](#headless) frontends do it:

```jsx
<div className="testimonials" data-better-live-preview-field="testimonials">
    …
</div>
```

Inside a set, a handle names that set's field: `{{ blp:image }}` in a page builder block selects the block's image. Without such a field in the innermost set, the handle names a top-level field. A full path, with the row id for each set, always works, also in a set that renders no text of its own: `{{ blp :handle="'page_builder.' + id + '.members'" }}` inside a `{{ page_builder }}` loop. The overlay warns in the browser console about names that match no field. Markers inside the element still win: clicking a quote's text selects its text field, and clicking around it selects the attribute's field.

## Configuration

Publish the config only when you need to turn the addon off, exclude field handles or style the outline:

```bash
php artisan vendor:publish --tag=better-live-preview-config
```

The comments in `config/statamic/better-live-preview.php` document each option, ignored handles and CSS overrides.

## Headless

For frontends that fetch content from Statamic's REST API or GraphQL and render it themselves.

1. Turn on the markers for API responses in `.env`:

    ```env
    BETTER_LIVE_PREVIEW_HEADLESS=true
    ```

    This covers core's REST API and GraphQL, and only requests with a Live Preview token. For your own endpoints, add the `better-live-preview` middleware to routes that run Statamic's token handler (routes in the `api` middleware group do):

    ```php
    Route::get('/api/pages/{slug}', ShowPage::class)->middleware('better-live-preview');
    ```

2. Point a [preview target](https://statamic.dev/live-preview#preview-targets) of the collection at the frontend, e.g. `https://example.com/{slug}`. Statamic adds `token` to the URL. Pass it on when the frontend fetches the content: `?token=` for REST, the `X-Statamic-Token` header for GraphQL.

3. Install the package in the frontend:

    ```bash
    npm install @el-schneider/statamic-better-live-preview
    ```

    and start it in the browser with the URL of your Statamic site. Outside the Live Preview frame it does nothing:

    ```js
    import { enableLivePreview } from '@el-schneider/statamic-better-live-preview';

    const stop = enableLivePreview({ cpOrigin: 'https://cms.example.com' });
    ```

    React with Vite (any client component that renders once, e.g. the root route):

    ```jsx
    useEffect(() => enableLivePreview({ cpOrigin: import.meta.env.VITE_STATAMIC_URL }), []);
    ```

    Next.js App Router, for a preview target with `refresh: false`:

    ```jsx
    'use client';

    export function LivePreview() {
        const router = useRouter();
        useEffect(
            () =>
                enableLivePreview({
                    cpOrigin: process.env.NEXT_PUBLIC_STATAMIC_URL,
                    onRefresh: () => router.refresh(),
                }),
            [router],
        );
        return null;
    }
    ```

    Nuxt, as `plugins/live-preview.client.ts`, with `runtimeConfig.public.statamicUrl` set:

    ```ts
    export default defineNuxtPlugin((nuxtApp) => {
        const cpOrigin = useRuntimeConfig().public.statamicUrl;
        nuxtApp.hook('app:mounted', () => enableLivePreview({ cpOrigin, onRefresh: () => refreshNuxtData() }));
    });
    ```

Options of `enableLivePreview()`:

- `cpOrigin` (required): the origin of the Control Panel or any URL on it, e.g. `'https://cms.example.com/cp'`. The page talks to no other page that frames it. Without a valid URL, it warns in the console and does nothing.
- `onRefresh(event)`: for preview targets with `refresh: false`, Statamic posts each edit to the frame instead of reloading it. Refetch your data here; `event` has the `url` and `token`. Without it, the page reloads.

The markers are zero-width characters at the end of text values. Use `stegaClean()` on values you compare, use as keys or slugs, or put into URLs and attributes:

```js
import { stegaClean } from '@el-schneider/statamic-better-live-preview';

const layout = stegaClean(entry.layout); // also cleans arrays and plain objects
```

- Don't cache responses for requests with a token in your own data layer (`fetch` caches, SWR or query keys without the token, a CDN). They hold the editor's unsaved changes.
- Server rendering works: fetch with the token on the server and in the browser, so both render the same text. The overlay leaves the page's DOM as the frontend rendered it, so hydration and re-renders are unaffected. Text copied from the preview has no markers.
- The Control Panel sends the field map to the frame. The frontend needs no extra API access, and editors need permission to view the entry or term.
- Images whose URL a framework or CDN rewrites (`/_next/image?url=…`) map only through their set, not by their URL. Add the [field attribute](#making-other-elements-clickable) to map them.
- Term previews over the API with the Eloquent driver need [statamic/eloquent-driver#661](https://github.com/statamic/eloquent-driver/pull/661).

## Limits

- Images and links whose URL doesn't match a field select their set. So does other content in a set without a marker or the field attribute.
- Content that renders outside any set and carries no marker, such as related entries' titles, selects nothing until it has the field attribute.
- Embedded players from another site (YouTube, Vimeo) take every click inside them, so the page never sees it. The field attribute still makes **Show in preview** outline the player. On a wrapper with a caption or padding, clicks there select the field.
- Table cells and list items that templates compare as data (`yes`/`no`, `✓`) carry a marker like other text; add their fields to `ignore_handles`.

## Requirements

- PHP 8.3+
- Statamic 6.14+

## License

MIT
