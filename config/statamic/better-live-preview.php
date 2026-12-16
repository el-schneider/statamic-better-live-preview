<?php

declare(strict_types=1);

return [

    /*
    |--------------------------------------------------------------------------
    | Enabled
    |--------------------------------------------------------------------------
    |
    | Better Live Preview only runs on Live Preview requests and never touches
    | saved content, static caches or API/GraphQL responses (unless you turn
    | on `headless` below). Set this to false to disable it for everyone;
    | editors can also toggle Inspect per browser in the Live Preview toolbar.
    |
    */

    'enabled' => env('BETTER_LIVE_PREVIEW_ENABLED', true),

    /*
    |--------------------------------------------------------------------------
    | Headless
    |--------------------------------------------------------------------------
    |
    | Adds the invisible markers to REST API and GraphQL responses for Live
    | Preview requests (those with a Live Preview token), so a headless
    | frontend can use click-to-edit with the npm package. Responses without
    | a token stay clean. Your own API routes opt in with the
    | `better-live-preview` middleware instead.
    |
    */

    'headless' => env('BETTER_LIVE_PREVIEW_HEADLESS', false),

    /*
    |--------------------------------------------------------------------------
    | Ignored field handles
    |--------------------------------------------------------------------------
    |
    | Fields matching these handles never receive invisible markers, also in
    | related entries. Add any field whose value your templates compare (==),
    | count (length, word_count), trim at the end (remove_right, ends_with),
    | hash or place in HTML attributes (id, class, href). Wildcards such as
    | `seo_*` and `*_id` are supported. Numbers, dates, URLs, emails, paths
    | and non-text `input_type` fields are skipped automatically.
    |
    */

    'ignore_handles' => [
        'slug',
        'id',
        '*_id',
        'anchor',
        '*_anchor',
        'url',
        '*_url',
        'href',
        'link',
        'email',
        '*_email',
        'class',
        '*_class',
        'icon',
        '*_icon',
        'seo_*',
        'meta_*',
        'og_*',
    ],

    /*
    |--------------------------------------------------------------------------
    | Outline
    |--------------------------------------------------------------------------
    |
    | Controls the highlight box and field label shown in Live Preview.
    | Colours accept hex values, CSS colour names or colour functions such as
    | `oklch(...)`. Set `halo_color` (e.g. '#ffffff') for a thin outer border
    | on busy backgrounds. `offset` is the gap around the element in pixels
    | (0-12).
    |
    | You can also override these in your site's CSS on `better-live-preview`
    | using `--better-live-preview-color`, `--better-live-preview-label-color`,
    | `--better-live-preview-halo-color` and `--better-live-preview-offset`.
    |
    */

    'outline' => [
        'color' => '#2563eb',
        'label_color' => '#ffffff',
        'halo_color' => null,
        'offset' => 3,
    ],

];
