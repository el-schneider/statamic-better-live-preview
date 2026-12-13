<?php

declare(strict_types=1);

use ElSchneider\BetterLivePreview\ServiceProvider;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Vite;
use Statamic\Facades\AssetContainer;
use Statamic\Facades\Entry;
use Statamic\Facades\Markdown;
use Statamic\Facades\Taxonomy;
use Statamic\Facades\Term;

beforeEach(function () {
    Storage::fake('assets', ['url' => '/assets']);
    AssetContainer::make('assets')->disk('assets')->save();
});

/** Publish form values as the CP sends them: rows carry `_id`, Bard sets `attrs.id`. */
function formValues(): array
{
    return [
        'title' => 'Welcome',
        'intro' => 'A short intro.',
        'website' => 'https://example.com',
        'anchor_id' => 'top',
        'price' => '42',
        'width' => 'wide',
        'teaser' => 'Some *markdown*.',
        'seo' => ['description' => 'Find us here'],
        'page_builder' => [
            ['_id' => 'hero-1', 'type' => 'hero', 'enabled' => true, 'heading' => 'Hello there'],
            ['_id' => 'faq-1', 'type' => 'faq', 'enabled' => true, 'items' => [['_id' => 'q-1', 'question' => 'Why?']]],
        ],
        'body' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'First '], ['type' => 'text', 'marks' => [['type' => 'bold']], 'text' => 'paragraph']]],
            ['type' => 'set', 'attrs' => ['id' => 'callout-1', 'enabled' => true, 'values' => ['type' => 'callout', 'title' => 'Heads up']]],
        ],
    ];
}

it('marks prose with field paths that name rows by their id', function () {
    $entry = page(['title' => 'Saved title']);

    $paths = hiddenPaths(livePreview($entry, formValues())->assertOk()->getContent());

    expect($paths)->toMatchArray([
        'Welcome' => 'title',
        'Hello there' => 'page_builder.hero-1.heading',
        'Why?' => 'page_builder.faq-1.items.q-1.question',
        'A short intro.' => 'intro',
        'Find us here' => 'seo.description',
        'paragraph' => 'body',
        'Heads up' => 'body.callout-1.title',
    ]);
});

it('leaves values that templates use as data alone', function () {
    $html = livePreview(page([]), formValues())->getContent();

    expect($html)
        ->toContain('<a class="website" href="https://example.com">')
        ->toContain('<section id="top" data-width="wide" data-price="42"></section>');
});

it('adds the overlay and a field map with labels, sets and link targets', function () {
    page(['title' => 'About'], 'about');
    $values = [...formValues(), 'related' => ['about-id']];

    $html = livePreview(page([]), $values)->getContent();

    $map = overlayConfig($html)['map'];

    expect($html)->toContain('<script type="module">')
        ->and($map['ref'])->toBe('entry::home-id')
        ->and($map['fields']['related']['urls'])->toBe(['/about'])
        ->and($map['fields']['page_builder.hero-1.heading'])->toBe(['label' => 'Heading', 'type' => 'text', 'set' => 'page_builder.hero-1'])
        ->and($map['sets']['page_builder.faq-1.items.q-1'])->toMatchArray(['parent' => 'page_builder.faq-1.items', 'set' => 'page_builder.faq-1'])
        ->and($map['sets']['body.callout-1'])->toMatchArray(['label' => 'Callout', 'type' => 'callout', 'parent' => 'body']);
});

it('records where assets and linked pages render', function (string $link, string $url) {
    Storage::disk('assets')->put('hero.jpg', 'image');
    page(['title' => 'About'], 'about');

    $html = livePreview(page([]), [...formValues(), 'image' => ['assets::hero.jpg'], 'cta' => $link])->getContent();
    $map = overlayConfig($html)['map'];

    expect($html)->toContain('<img class="image" src="/assets/hero.jpg"')->toContain('<a class="cta" href="'.$url.'"')
        ->and($map['fields']['image'])->toMatchArray(['urls' => ['/assets/hero.jpg'], 'assets' => ['assets::hero.jpg']])
        ->and($map['fields']['cta']['urls'])->toBe([$url]);
})->with([
    'entry' => ['entry::about-id', '/about'],
    'external URL' => ['https://example.com/', 'https://example.com/'],
]);

it('marks new entries, which have no id yet', function () {
    page([], 'about');

    $url = $this->actingAs(editor())->postJson(cp_route('collections.entries.preview.create', ['pages', 'default']), [
        'blueprint' => 'page',
        'preview' => [...formValues(), 'slug' => 'new-page'],
    ])->assertOk()->json('url');
    $html = $this->get($url)->assertOk()->getContent();

    expect(overlayConfig($html)['map']['ref'])->toBe('entry::')
        ->and(hiddenPaths($html))->toMatchArray(['Welcome' => 'title', 'Hello there' => 'page_builder.hero-1.heading']);
});

it('marks taxonomy terms', function () {
    Taxonomy::make('tags')->title('Tags')->save();
    Term::make('news')->taxonomy('tags')->blueprint('tag')->dataForLocale('default', ['title' => 'News'])->save();

    $url = $this->actingAs(editor())->postJson(cp_route('taxonomies.terms.preview.edit', ['tags', 'news', 'default']), [
        'blueprint' => 'tag',
        'preview' => ['title' => 'Latest news', 'description' => 'What happened.'],
    ])->assertOk()->json('url');
    $html = $this->get($url)->assertOk()->getContent();

    expect(overlayConfig($html)['map']['ref'])->toBe('term::tags::news::default')
        ->and(hiddenPaths($html))->toMatchArray(['Latest news' => 'title', 'What happened.' => 'description']);
});

it('passes the CSP nonce to the overlay script', function () {
    Vite::useCspNonce('n0nce');

    expect(livePreview(page([]), formValues())->getContent())->toContain('<script type="module" nonce="n0nce">');
});

it('changes nothing outside Live Preview', function () {
    page(formValues());

    $this->get('/home')
        ->assertOk()
        ->assertSee('Hello there')
        ->assertDontSee('better-live-preview-config')
        ->assertDontSee("\u{200B}", false);
});

it('strips the payloads from responses that get no overlay', function () {
    $response = livePreview(page(['content_type' => 'xml']), formValues());

    expect($response->headers->get('Content-Type'))->toContain('xml')
        ->and($response->getContent())->toContain('Welcome')->not->toMatch(HIDDEN_CHARACTERS);
});

it('changes nothing when the editor switches it off in the toolbar', function () {
    $html = livePreview(page([]), formValues(), ['better_live_preview' => false])->getContent();

    expect($html)->not->toMatch(HIDDEN_CHARACTERS)->not->toContain('better-live-preview-config');
});

it('changes nothing when disabled in the config', function () {
    config(['statamic.better-live-preview.enabled' => false]);

    $html = livePreview(page([]), formValues())->getContent();

    expect($html)->not->toMatch(HIDDEN_CHARACTERS)->not->toContain('better-live-preview-config');
});

it('adds the toolbar switches only when enabled in the config', function () {
    expect(config('statamic.live_preview.inputs'))->toHaveKeys(['better_live_preview', 'better_live_preview_follow']);

    config(['statamic.better-live-preview.enabled' => false, 'statamic.live_preview.inputs' => []]);
    app()->getProvider(ServiceProvider::class)->bootAddon();

    expect(config('statamic.live_preview.inputs'))->toBe([]);
});

it('keeps the stored entry clean, also when saved after a preview', function () {
    $entry = page(['title' => 'Saved title']);

    livePreview($entry, formValues())->assertOk();

    // The Stache still holds the previewed item in tests; saving it writes its data, not the preview's values.
    Entry::find('home-id')->save();

    expect(file_get_contents($entry->path()))->toContain('Saved title')->not->toMatch(HIDDEN_CHARACTERS);
});

it('does not mark values in API responses for headless previews', function () {
    $entry = page([]);

    $token = $this->actingAs(editor())->postJson(cp_route('collections.entries.preview.edit', ['pages', $entry->id()]), [
        'blueprint' => 'page',
        'preview' => formValues(),
    ])->json('token');

    $this->getJson('/api/collections/pages/entries/home-id?token='.$token)
        ->assertOk()
        ->assertJsonPath('data.title', 'Welcome')
        ->assertJsonPath('data.intro', 'A short intro.');
});

it('marks each value once when the preview reloads from a cache that keeps objects', function () {
    // The array store (and Octane) returns the cached item itself, not a copy.
    expect(config('cache.default'))->toBe('array');
    $url = $this->actingAs(editor())->postJson(cp_route('collections.entries.preview.edit', ['pages', page([])->id()]), [
        'blueprint' => 'page',
        'preview' => formValues(),
    ])->json('url');

    $this->get($url);
    $html = $this->get($url)->getContent();

    preg_match('~<h2>(.*?)</h2>~u', $html, $heading);
    $onePayload = 4 + 4 * strlen('{"path":"page_builder.hero-1.heading"}');

    expect(preg_match_all(HIDDEN_CHARACTERS, $heading[1]))->toBe($onePayload);
});

it('reads an emptied ignore_handles config as no handles', function () {
    config(['statamic.better-live-preview.ignore_handles' => null]);

    expect(hiddenPaths(livePreview(page([]), formValues())->assertOk()->getContent()))->toContain('title');
});

it('passes the outline style from the config to the overlay', function () {
    config(['statamic.better-live-preview.outline' => [
        'color' => 'oklch(0.6 0.2 30)',
        'label_color' => '#000',
        'halo_color' => 'white',
        'offset' => 6,
    ]]);

    $outline = overlayConfig(livePreview(page([]), formValues())->getContent())['outline'];

    expect($outline)->toBe(['color' => 'oklch(0.6 0.2 30)', 'labelColor' => '#000', 'haloColor' => 'white', 'offset' => 6]);
});

it('falls back to the default outline for values that could inject CSS', function () {
    config(['statamic.better-live-preview.outline' => [
        'color' => 'red; } body { display: none',
        'label_color' => 'url(https://example.com/x.png)',
        'halo_color' => '#fff;}',
        'offset' => 400,
    ]]);

    $outline = overlayConfig(livePreview(page([]), formValues())->getContent())['outline'];

    expect($outline)->toBe(['color' => '#2563eb', 'labelColor' => '#ffffff', 'haloColor' => null, 'offset' => 3]);
});

it('marks Markdown that ends in prose', function () {
    $html = livePreview(page([]), [...formValues(), 'teaser' => "# Title\n\nSome *markdown*."])->getContent();

    expect(hiddenPaths($html))->toContain('teaser');
});

it('leaves Markdown that ends in block syntax rendering as it does without the preview', function (string $markdown) {
    $html = livePreview(page([]), [...formValues(), 'teaser' => $markdown])->getContent();

    preg_match('~<div class="teaser">(.*?)</div>~s', $html, $teaser);

    expect($teaser[1])->toBe(Markdown::parse($markdown));
})->with([
    'closing code fence' => ["Some code:\n\n```\necho 1;\n```"],
    'thematic break' => ["Some text.\n\n---"],
    'setext heading' => ["A heading\n========="],
    'link reference' => ["See [the docs][docs].\n\n[docs]: https://example.com"],
]);

it('encodes empty sets as a JSON object so parseConfig accepts entries without sets', function () {
    $html = livePreview(page([]), [...formValues(), 'page_builder' => [], 'body' => []])->assertOk()->getContent();

    expect($html)->toContain('"sets":{}');
});
