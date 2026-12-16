# Better Live Preview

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
- **Tables, lists and videos**: table cells and list items map to their field, video embeds (YouTube, Vimeo, files) and YouTube thumbnails by URL.
- **Related entries**: team members, testimonials or article cards that an entries field pulls in map to that field (`Related articles › <title> › Excerpt`), with or without a link, image included. A click selects the entry in the field. One level deep: the related entries' own relations are not mapped. An entry in several entries fields maps to the first. Related entries carry markers on their title and long text (textarea, Markdown, Bard) only, so templates can keep comparing short fields like `{{ if role == "Founder" }}`. Related terms get no markers; links to them map through their URL. As in core, don't save entries during a Live Preview request (in a template, a listener or an inline job): the Stache would cache the previewed values with their markers.
- **Show in preview**: hover a field in the form to outline it in the preview, or use **Show in preview** on any field or set to scroll the preview to it. Works in the pop-out window too.
- **Follow focus**: optional toolbar toggle that scrolls the preview to whichever field you are editing.
- **Inspect switch**: turn click-to-edit on or off from the Live Preview toolbar, remembered per browser.
- **Configurable outline**: change the outline colour, label colour, halo and offset in the config file or via CSS custom properties.
- **Zero production footprint**: runs only on Live Preview requests. Nothing is saved to your content, static caches stay untouched, and API/GraphQL responses stay clean unless you turn on [headless](#headless) mode.
- **Headless frontends**: the same click-to-edit for React, Next.js, Vue, Nuxt or plain JavaScript frontends that render content from the REST API or GraphQL.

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
- Images whose URL a framework or CDN rewrites (`/_next/image?url=…`) map only through their set, not by their URL.
- Term previews over the API with the Eloquent driver need [statamic/eloquent-driver#661](https://github.com/statamic/eloquent-driver/pull/661).

## Limits

- Embedded videos from other sites (YouTube, Vimeo) get no outline on hover; clicking one selects its field and plays it.
- Table cells and list items that templates compare as data (`yes`/`no`, `✓`) carry a marker like other text; add their fields to `ignore_handles`.

## Requirements

- PHP 8.3+
- Statamic 6.14+

## License

MIT
