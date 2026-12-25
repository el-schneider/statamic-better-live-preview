# Headless setup

Use Better Live Preview with React, Next.js, Vue, Nuxt or plain JavaScript frontends via Statamic's REST API or GraphQL.

## 1. Enable headless mode

Add this to `.env` to enable markers on REST API and GraphQL requests that include a Live Preview token:

```env
BETTER_LIVE_PREVIEW_HEADLESS=true
```

For custom routes that run Statamic's token handler (including routes in the `api` middleware group), add the `better-live-preview` middleware:

```php
Route::get('/api/pages/{slug}', ShowPage::class)->middleware('better-live-preview');
```

## 2. Configure the preview target

Point a collection [preview target](https://statamic.dev/live-preview#preview-targets) at your frontend, such as `https://example.com/{slug}`.

Forward Statamic's `token` query parameter on every API request:

- REST: `?token=<token>`
- GraphQL: `X-Statamic-Token: <token>` header

## 3. Install the frontend package

```bash
npm install @el-schneider/statamic-better-live-preview
```

Call `enableLivePreview()` in the browser; it does nothing outside Live Preview.

### Plain JavaScript

```js
import { enableLivePreview } from '@el-schneider/statamic-better-live-preview';

const stop = enableLivePreview({ cpOrigin: 'https://cms.example.com' });
```

### React (Vite)

Call once in a root client component:

```jsx
useEffect(() => enableLivePreview({ cpOrigin: import.meta.env.VITE_STATAMIC_URL }), []);
```

### Next.js (App Router)

For a preview target with `refresh: false`:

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

### Nuxt

In `plugins/live-preview.client.ts`, with `runtimeConfig.public.statamicUrl` set:

```ts
export default defineNuxtPlugin((nuxtApp) => {
    const cpOrigin = useRuntimeConfig().public.statamicUrl;
    nuxtApp.hook('app:mounted', () => enableLivePreview({ cpOrigin, onRefresh: () => refreshNuxtData() }));
});
```

## Options

- `cpOrigin` (required): Control Panel origin or any URL on it (such as `'https://cms.example.com/cp'`). An invalid URL logs a console warning and disables the overlay.
- `onRefresh(event)`: runs on edits when the preview target sets `refresh: false`. `event` contains `url`, `token` and optional `reference` (`entry::<id>`). Without it, the page reloads.

## Cleaning values

Call `stegaClean()` on text values you compare or use as keys, slugs, URLs or HTML attributes:

```js
import { stegaClean } from '@el-schneider/statamic-better-live-preview';

const layout = stegaClean(entry.layout); // also cleans arrays and plain objects
```

## Pitfalls

- Never cache responses to requests with a token in a CDN, `fetch` cache, SWR or query cache.
- For SSR, fetch with the token on both server and browser to avoid hydration mismatches.
- Editors need permission to view the entry or term.
- Rewritten image URLs (such as `/_next/image`) need `data-better-live-preview-field`; see [field-attribute.md](field-attribute.md).
- Term previews over the API with the Eloquent driver require [statamic/eloquent-driver#661](https://github.com/statamic/eloquent-driver/pull/661).
