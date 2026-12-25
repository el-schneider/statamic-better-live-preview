<?php

declare(strict_types=1);

use ElSchneider\BetterLivePreview\LivePreview;
use ElSchneider\BetterLivePreview\PreviewEncoder;
use ElSchneider\BetterLivePreview\ServiceProvider;
use ElSchneider\BetterLivePreview\Stega;
use ElSchneider\BetterLivePreview\Tags\BetterLivePreview as BetterLivePreviewTag;
use Illuminate\Support\Facades\Blade;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Vite;
use Statamic\Contracts\View\Antlers\Parser as AntlersParser;
use Statamic\Facades\AssetContainer;
use Statamic\Facades\Entry;
use Statamic\Facades\Markdown;
use Statamic\Facades\Taxonomy;
use Statamic\Facades\Term;
use Tests\__fixtures__\ContainerExtension;

beforeEach(function () {
    Storage::fake('assets', ['url' => '/assets']);
    AssetContainer::make('assets')->disk('assets')->save();
});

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
        ->and($map['fields']['width'])->toBe(['label' => 'Width', 'type' => 'select'])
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

it('marks the prose items of lists and the prose cells of tables', function () {
    $html = livePreview(page([]), [
        ...formValues(),
        'features' => ['Site survey', '42'],
        'pricing' => [['cells' => ['Package', 'Fee']], ['cells' => ['Compact', '€6,800']], ['cells' => ['Large', '9000']]],
    ])->getContent();

    expect(hiddenPaths($html))->toMatchArray([
        'Site survey' => 'features',
        'Package' => 'pricing',
        'Fee' => 'pricing',
        'Compact' => 'pricing',
        '€6,800' => 'pricing',
    ])->and($html)->toContain('<li>42</li>')->toContain('<td>9000</td>');
});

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

it('adds the field attribute that the tag and its aliases name in Live Preview', function () {
    expect(livePreview(page([]), formValues())->getContent())
        ->toContain('<figure class="video" data-better-live-preview-field="video"></figure><i data-better-live-preview-field="video"></i><b data-better-live-preview-field="video"></b>');
});

it('leaves a tag alias to the site or addon that registered it first', function () {
    app('statamic.extensions')[Statamic\Tags\Tags::class]['editable'] = Statamic\Tags\Dump::class;

    expect(BetterLivePreviewTag::aliases())->toBe(['blp']);
});

it('escapes the field attribute, and Blade checks for Live Preview when the view renders', function () {
    // Blade directives need a space before them.
    $blade = "<img @blp('a<b>&c')>";

    expect(LivePreview::fieldAttribute('a<b>&c'))->toBe('')
        ->and(Blade::render($blade))->toBe('<img >');

    request()->attributes->set(LivePreview::ATTRIBUTE, ['item' => null, 'fields' => []]);

    // Blade::render() compiles the same string to the same cached view.
    expect(LivePreview::fieldAttribute('a<b>&c'))->toBe(' data-better-live-preview-field="a&lt;b&gt;&amp;c"')
        ->and(Blade::render($blade))->toBe('<img  data-better-live-preview-field="a&lt;b&gt;&amp;c">');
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
        ->assertDontSee("\u{200B}", false)
        ->assertSee('<figure class="video"></figure><i></i><b></b>', false);
});

it('strips the payloads from responses that get no overlay', function () {
    $response = livePreview(page(['content_type' => 'xml']), formValues());

    expect($response->headers->get('Content-Type'))->toContain('xml')
        ->and($response->getContent())->toContain('Welcome')->not->toMatch(HIDDEN_CHARACTERS);
});

it('changes nothing when the editor switches it off in the toolbar', function () {
    $html = livePreview(page([]), formValues(), ['better_live_preview' => false])->getContent();

    expect($html)->not->toMatch(HIDDEN_CHARACTERS)->not->toContain('better-live-preview-config')->not->toContain('data-better-live-preview-field');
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

it('places the payload before trailing whitespace, where truncate cuts it before the punctuation', function (string $intro, string $marked) {
    $entry = page(['intro' => $intro]);

    PreviewEncoder::encode($entry, []);

    expect($entry->get('intro'))->toBe($marked.Stega::encode(['path' => 'intro']).substr($intro, strlen($marked)));
})->with([
    'trailing newline' => ["Ends with a newline\n", 'Ends with a newline'],
    'trailing period' => ['Ends with a period.', 'Ends with a period.'],
    'trailing punctuation and spaces' => ['Really?! ', 'Really?!'],
    'CJK full stop' => ['これはテストです。', 'これはテストです。'],
]);

it('keeps the punctuation of text that truncate shortens to its own length', function () {
    $entry = page(['intro' => 'Ends with a period.']);

    PreviewEncoder::encode($entry, []);

    expect(Stega::strip((string) Statamic\Facades\Antlers::parse('{{ intro | truncate:19 }}', ['intro' => $entry->get('intro')])))->toBe('Ends with a period.');
});

it('places the payload in Markdown only where the output stays the same without it', function (string $markdown, ?string $marked) {
    Markdown::addExtension(fn () => new ContainerExtension);
    $entry = page(['teaser' => $markdown]);
    $off = (string) $entry->augmentedValue('teaser');

    PreviewEncoder::encode($entry, []);
    $on = (string) $entry->augmentedValue('teaser');

    expect(Stega::strip($on))->toBe($off)
        ->and(hiddenPaths($on))->toBe($marked === null ? [] : [$marked => 'teaser']);
})->with([
    'trailing newline' => ["Some text.\n", 'Some text'],
    'trailing period' => ['Some *markdown*.', ''],
    'combining mark before punctuation' => ["Cafe\u{0301}!", "Cafe\u{0301}"],
    'CJK full stop' => ['これはテストです。', 'これはテストです'],
    'container end' => ["::: tip\nBe careful.\n:::\n", 'Be careful'],
    'custom element named like code' => ["<code-block>hi</code-block>\n\nParagraph.", 'Paragraph'],
    'emphasis end' => ['Ask **what shape should it take?**', null],
    'table end' => ["| a | b |\n| - | - |\n| 1 | two |\n", null],
    'HTML block end' => ["Text.\n\n<figure>\n<img src=\"/a.jpg\" alt=\"\">\n</figure>\n", null],
    'HTML block and a rule' => ["<div>hi</div>\n\n---", null],
    'code end' => ["Some code:\n\n```\necho 1;\n```", null],
    'unclosed code' => ["Some code:\n\n```\necho 1;\n", null],
    'thematic break' => ["Some text.\n\n---", null],
    'setext heading' => ["A heading\n=========", null],
    'link reference' => ["See [the docs][docs].\n\n[docs]: https://example.com", null],
    'link reference with a title' => ["See [x][1].\n\n[1]: /x \"Title\"", null],
    'link end' => ['See [the docs](https://x.com/a).', ''],
    'link reference URL end' => ["See [x][1]\n\n[1]: https://x.com/a.", null],
    'class attribute' => ["Hello\n{.lead}", null],
    'id attribute' => ["## Heading\n{#my-id}", null],
    'link target attribute' => ['[Docs](https://example.com){target=_blank}', ''],
]);

it('keeps the Markdown payload out of Antlers tags', function (array $config, string $markdown, bool $marked) {
    $entry = page(['teaser' => $markdown]);
    $entry->blueprint()->ensureFieldHasConfig('teaser', $config);
    $render = fn () => (string) $entry->augmentedValue('teaser')->antlersValue(app(AntlersParser::class), ['name' => 'Ada', 'show' => true]);
    $off = $render();

    PreviewEncoder::encode($entry, []);

    expect(Stega::strip($render()))->toBe($off)
        ->and($entry->get('teaser'))->not->toMatch('/\{\{(?:(?!\}\}).)*\x{200B}/su')
        ->and($entry->get('teaser') !== $markdown)->toBe($marked);
})->with([
    'antlers' => [['antlers' => true]],
    'antlers and smartypants' => [['antlers' => true, 'smartypants' => true]],
])->with([
    'variable before a period' => ['Hello {{ name }}.', true],
    'condition at the end' => ['{{ if show }}Hello{{ /if }}', true],
    'variable in emphasis' => ['Ask **{{ name }}?**', false],
    'variable and a rule' => ["{{ name }}\n\n---", false],
]);

it('checks the Markdown payload with smart punctuation', function () {
    $entry = page(['teaser' => 'She said "hello."']);
    $entry->blueprint()->ensureFieldHasConfig('teaser', ['smartypants' => true]);
    $off = (string) $entry->augmentedValue('teaser');

    PreviewEncoder::encode($entry, []);
    $on = (string) $entry->augmentedValue('teaser');

    expect(Stega::strip($on))->toBe($off)->and(hiddenPaths($on))->toBe(['She said “hello' => 'teaser']);
});

it('leaves Markdown unmarked when its parser fails', function () {
    Exceptions::fake();
    $entry = page(['teaser' => 'Some text.']);
    $entry->blueprint()->ensureFieldHasConfig('teaser', ['parser' => 'missing']);

    PreviewEncoder::encode($entry, []);

    expect($entry->get('teaser'))->toBe('Some text.');
    Exceptions::assertReported(InvalidArgumentException::class);
});

it('places the Bard payload in the last text that is not code', function (array $content, int $index, string $marked) {
    $entry = page(['body' => [['type' => 'paragraph', 'content' => $content]]]);

    PreviewEncoder::encode($entry, []);

    $text = $content[$index]['text'];
    $content[$index]['text'] = $marked.Stega::encode(['path' => 'body', 'at' => [0]]).substr($text, strlen($marked));

    expect($entry->get('body')[0]['content'])->toBe($content);
})->with([
    'trailing punctuation and space' => [[['type' => 'text', 'text' => 'Ends here. ']], 0, 'Ends here.'],
    'inline code at the end' => [[['type' => 'text', 'text' => 'Run '], ['type' => 'text', 'text' => 'php artisan', 'marks' => [['type' => 'code']]]], 0, 'Run'],
    'hard break at the end' => [[['type' => 'text', 'text' => 'Line one.'], ['type' => 'hardBreak']], 0, 'Line one.'],
    'text after a hard break' => [[['type' => 'text', 'text' => 'Line one'], ['type' => 'hardBreak'], ['type' => 'text', 'text' => 'Line two!']], 2, 'Line two!'],
]);

it('gives every Bard block its position, without counting the empty ones that remove_empty_nodes drops', function (mixed $removeEmptyNodes) {
    $text = fn (string $text): array => ['type' => 'text', 'text' => $text];
    $paragraph = fn (string $value): array => ['type' => 'paragraph', 'content' => [$text($value)]];
    $body = [
        ['type' => 'paragraph'],
        ['type' => 'heading', 'attrs' => ['level' => 2], 'content' => [$text('Title')]],
        ['type' => 'paragraph'],
        ['type' => 'set', 'attrs' => ['id' => 'callout-1', 'values' => ['type' => 'callout', 'title' => 'Heads up']]],
        ['type' => 'bulletList', 'content' => [
            ['type' => 'listItem', 'content' => [$paragraph('One')]],
            ['type' => 'listItem', 'content' => [$paragraph('Two'), ['type' => 'bulletList', 'content' => [['type' => 'listItem', 'content' => [$paragraph('Deep')]]]]]],
        ]],
    ];
    $entry = page([]);
    $entry->blueprint()->ensureFieldHasConfig('body', ['remove_empty_nodes' => $removeEmptyNodes]);
    $entry->set('body', $entry->blueprint()->field('body')->setValue($body)->process()->value());

    PreviewEncoder::encode($entry, []);

    $marked = json_encode($entry->get('body'), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    expect($marked)
        ->toContain('Title'.Stega::encode(['path' => 'body', 'at' => [0]]))
        ->toContain('Heads up'.Stega::encode(['path' => 'body.callout-1.title']))
        ->toContain('One'.Stega::encode(['path' => 'body', 'at' => [2, 0, 0]]))
        ->toContain('Two'.Stega::encode(['path' => 'body', 'at' => [2, 1, 0]]))
        ->toContain('Deep'.Stega::encode(['path' => 'body', 'at' => [2, 1, 1, 0, 0]]));
})->with([false, true, 'trim']);

it('gives inline Bard, which is a single block, no position', function () {
    $entry = page(['body' => [['type' => 'text', 'text' => 'Inline']]]);

    PreviewEncoder::encode($entry, []);

    expect($entry->get('body')[0]['text'])->toBe('Inline'.Stega::encode(['path' => 'body']));
});

it('leaves Bard code alone', function () {
    $entry = page(['body' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'php artisan', 'marks' => [['type' => 'code']]]]]]]);

    PreviewEncoder::encode($entry, []);

    expect($entry->get('body')[0]['content'][0]['text'])->toBe('php artisan');
});

it('leaves Bard code blocks alone', function () {
    $body = [['type' => 'codeBlock', 'content' => [['type' => 'text', 'text' => 'echo 1;']]]];

    $html = livePreview(page([]), [...formValues(), 'body' => $body])->getContent();

    expect($html)->toContain('echo 1;</code>')->and(hiddenPaths($html))->not->toContain('body');
});

it('encodes empty sets as a JSON object so parseConfig accepts entries without sets', function () {
    $html = livePreview(page([]), [...formValues(), 'page_builder' => [], 'body' => []])->assertOk()->getContent();

    expect($html)->toContain('"sets":{}');
});
