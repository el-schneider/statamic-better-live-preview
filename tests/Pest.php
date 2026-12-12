<?php

declare(strict_types=1);

use Illuminate\Testing\TestResponse;
use Statamic\Auth\User;
use Statamic\Entries\Entry as EntryItem;
use Statamic\Facades\Collection;
use Statamic\Facades\Entry;
use Statamic\Facades\User as Users;
use Tests\TestCase;

uses(TestCase::class)->in('Feature');

/** The zero-width characters of a stega payload. */
const HIDDEN_CHARACTERS = "/[\u{200B}\u{200C}\u{200D}\u{FEFF}]/u";

function editor(): User
{
    $user = Users::make()->email('editor@example.com')->makeSuper();
    $user->save();

    return $user;
}

/**
 * @param  array<string, mixed>  $data
 */
function page(array $data, string $slug = 'home'): EntryItem
{
    if (! Collection::findByHandle('pages')) {
        Collection::make('pages')->title('Pages')->routes('/{slug}')->template('page')->save();
    }

    $entry = Entry::make()->id($slug.'-id')->collection('pages')->blueprint('page')->slug($slug)->data($data);
    $entry->save();

    return $entry;
}

/**
 * Posts the publish form values to Live Preview, as the CP does, and loads the preview page.
 *
 * @param  array<string, mixed>  $values  Pre-processed publish form values
 * @param  array<string, mixed>  $extras  Values of Live Preview toolbar inputs
 */
function livePreview(EntryItem $entry, array $values, array $extras = []): TestResponse
{
    $response = test()->actingAs(editor())->postJson(cp_route('collections.entries.preview.edit', ['pages', $entry->id()]), [
        'blueprint' => 'page',
        'preview' => $values,
        'extras' => $extras,
    ])->assertOk();

    return test()->get($response->json('url'));
}

/**
 * Text before each payload, mapped to the payload's path. Decodes the format independently
 * of Stega::encode() (see resources/js/stega.test.ts for the check against @vercel/stega).
 *
 * @return array<string, string> text => path
 */
function hiddenPaths(string $html): array
{
    preg_match_all('/([^<>\x{200B}\x{200C}\x{200D}\x{FEFF}]*?)([\x{200B}\x{200C}\x{200D}\x{FEFF}]{8,})/u', $html, $matches, PREG_SET_ORDER);
    $digits = ["\u{200B}" => 0, "\u{200C}" => 1, "\u{200D}" => 2, "\u{FEFF}" => 3];
    $paths = [];

    foreach ($matches as [, $text, $run]) {
        $characters = array_slice(mb_str_split($run), 4);
        $json = '';

        foreach (array_chunk($characters, 4) as $byte) {
            $json .= chr(array_reduce($byte, fn (int $value, string $character) => $value << 2 | $digits[$character], 0));
        }

        $paths[trim($text)] = json_decode($json, true, flags: JSON_THROW_ON_ERROR)['path'];
    }

    return $paths;
}

/**
 * @return array{map: array<string, mixed>, outline: array<string, mixed>}
 */
function overlayConfig(string $html): array
{
    preg_match('~<script type="application/json" id="better-live-preview-config">(.*?)</script>~', $html, $match);

    return json_decode($match[1] ?? 'null', true, flags: JSON_THROW_ON_ERROR);
}
