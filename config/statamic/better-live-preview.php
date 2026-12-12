<?php

declare(strict_types=1);

return [

    /*
    |--------------------------------------------------------------------------
    | Enabled
    |--------------------------------------------------------------------------
    |
    | Better Live Preview only ever runs inside Live Preview. Set this to false to
    | turn it off for everyone; editors can also switch it off per browser
    | with the toggle in the Live Preview toolbar.
    |
    */

    'enabled' => env('BETTER_LIVE_PREVIEW_ENABLED', true),

    /*
    |--------------------------------------------------------------------------
    | Ignored field handles
    |--------------------------------------------------------------------------
    |
    | Text in these fields never carries a hidden marker. Add handles whose
    | values your templates compare, slugify, count or put in attributes such
    | as `id`, `class` or `href`. Wildcards are allowed: `seo_*`, `*_id`.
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
    | How the preview outlines the element under the pointer and labels its
    | field. Pick a colour that stands out on your site's design. A halo
    | colour adds a thin second line around the outline, for designs where
    | one colour isn't enough. Colours are hex values, CSS colour functions
    | such as `oklch(...)` or colour names; the offset is the gap between
    | element and outline, in pixels (0–12).
    |
    */

    'outline' => [
        'color' => '#2563eb',
        'label_color' => '#ffffff',
        'halo_color' => null,
        'offset' => 3,
    ],

];
