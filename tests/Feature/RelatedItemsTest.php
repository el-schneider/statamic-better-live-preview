<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Storage;
use Statamic\Facades\AssetContainer;
use Statamic\Facades\Blink;
use Statamic\Facades\Collection;
use Statamic\Facades\Entry;
use Statamic\Facades\Site;
use Statamic\Facades\Stache;
use Statamic\Facades\Taxonomy;
use Statamic\Facades\Term;

beforeEach(function () {
    // Two sites from the start: the Stache lays out entry files per site.
    config(['statamic.system.multisite' => true]);
    Site::setSites([
        'default' => ['name' => 'English', 'url' => '/', 'locale' => 'en_US'],
        'de' => ['name' => 'German', 'url' => '/de/', 'locale' => 'de_DE'],
        'fr' => ['name' => 'French', 'url' => '/fr/', 'locale' => 'fr_FR'],
    ]);
    Collection::make('pages')->routes('/{slug}')->template('page')->sites(['default', 'de', 'fr'])->save();
    Storage::fake('assets', ['url' => '/assets']);
    AssetContainer::make('assets')->disk('assets')->save();
    Taxonomy::make('tags')->title('Tags')->save();
    Term::make('news')->taxonomy('tags')->blueprint('tag')->dataForLocale('default', ['title' => 'News'])->save();
    $this->about = page(['title' => 'About us', 'intro' => 'Who we are.', 'role' => 'Founder', 'features' => ['Small team']], 'about');
    page(['title' => 'Ines'], 'ines');
});

/** Form values that relate to other entries and a term, at the top level and inside a set. */
function relatedValues(): array
{
    $values = formValues();
    $values['page_builder'][0]['people'] = ['ines-id'];

    return [...$values, 'related' => ['about-id', 'home-id'], 'tags' => ['news']];
}

it('marks the entries that entries fields point to, also inside sets', function () {
    $html = livePreview(page([]), relatedValues())->assertOk()->getContent();
    $map = overlayConfig($html)['map'];

    expect(hiddenPaths($html))->toMatchArray([
        'About us' => 'related.0.title',
        'Who we are.' => 'related.0.intro',
        'Ines' => 'page_builder.hero-1.people.0.title',
    ])
        ->and($map['sets']['related.0'])->toBe(['label' => 'About us', 'type' => '', 'parent' => 'related'])
        ->and($map['sets']['page_builder.hero-1.people.0'])->toBe(['label' => 'Ines', 'type' => '', 'parent' => 'page_builder.hero-1.people', 'set' => 'page_builder.hero-1'])
        ->and($map['fields']['related.0.intro'])->toBe(['label' => 'Intro', 'type' => 'textarea', 'set' => 'related.0'])
        // The previewed item relates to itself: its own paths cover it.
        ->and($map['sets'])->not->toHaveKey('related.1');
});

it('skips disabled sets and the related entries in them', function () {
    $values = relatedValues();
    $values['page_builder'][0]['enabled'] = false;
    $values['body'][1]['attrs']['enabled'] = false;

    $map = overlayConfig(livePreview(page([]), $values)->getContent())['map'];

    expect($map['sets'])->not->toHaveKey('page_builder.hero-1')->not->toHaveKey('page_builder.hero-1.people.0')->not->toHaveKey('body.callout-1');
});

it('maps the relations of related entries no further', function () {
    page(['title' => 'About us', 'intro' => 'Who we are.', 'related' => ['ines-id']], 'about');

    $map = overlayConfig(livePreview(page([]), relatedValues())->getContent())['map'];

    expect($map['fields']['related.0.related'])->toBe(['label' => 'Related', 'type' => 'entries', 'set' => 'related.0']);
});

it('leaves related terms alone', function () {
    $html = livePreview(page([]), relatedValues())->getContent();

    expect($html)->toContain('<ul class="tags"><li>News</li></ul>')
        ->and(overlayConfig($html)['map']['sets'])->not->toHaveKey('tags.0');
});

it('leaves the short text of related items unmarked, as templates compare it', function () {
    $html = livePreview(page([]), relatedValues())->getContent();

    expect($html)->toContain('<em>Founder</em>')
        ->and(hiddenPaths($html))->toMatchArray(['About us' => 'related.0.title', 'Who we are.' => 'related.0.intro'])
        ->not->toContain('related.0.role');
});

it('leaves the list items of related items unmarked, like short text', function () {
    $html = livePreview(page([]), relatedValues())->getContent();

    expect($html)->toContain('<b>Small team</b>')
        ->and(hiddenPaths($html))->not->toContain('related.0.features');
});

it('marks a single relation, which core caches per request', function () {
    $html = livePreview(page([]), [...formValues(), 'author' => ['ines-id']])->getContent();

    expect($html)->toMatch('~<p class="author">Ines[\x{200B}-\x{200D}\x{FEFF}]+</p>~u')
        ->and(hiddenPaths($html)['Ines'])->toBe('author.0.title');
});

it('names related entries by their position in the stored ids, which also hold drafts and missing entries', function () {
    tap(page(['title' => 'Draft'], 'draft'))->published(false)->save();

    $html = livePreview(page([]), [...formValues(), 'related' => ['missing-id', 'draft-id', 'about-id']])->getContent();

    expect(hiddenPaths($html)['About us'])->toBe('related.2.title')
        ->and(overlayConfig($html)['map']['sets'])->toHaveKey('related.2')->not->toHaveKey('related.0');
});

it('marks the values a localized entry inherits from its origin', function () {
    $this->about->makeLocalization('de')->id('about-de')->save();
    $home = tap(page([])->makeLocalization('de')->id('home-de'))->save();

    $html = livePreview($home, [...formValues(), 'related' => ['about-id']])->assertOk()->getContent();

    expect(hiddenPaths($html))->toMatchArray(['About us' => 'related.0.title', 'Who we are.' => 'related.0.intro']);
});

it('finds a related entry stored as its localization in another site', function () {
    $this->about->makeLocalization('de')->id('about-de')->save();
    $this->about->makeLocalization('fr')->id('about-fr')->save();
    $home = tap(page([])->makeLocalization('fr')->id('home-fr'))->save();

    $html = livePreview($home, [...formValues(), 'related' => ['ines-id', 'about-de']])->assertOk()->getContent();

    // Ines has no French localization; the German about page renders as the French one.
    expect(hiddenPaths($html)['About us'])->toBe('related.1.title');
});

it('runs no computed values of related entries', function () {
    Collection::computed('pages', 'expensive', fn () => throw new RuntimeException('Computed while encoding'));
    // Core keeps the callbacks it looked up per request in Blink, and entries keep theirs; this one is new.
    Blink::flush();
    page(['title' => 'Contact', 'intro' => 'Say hello.'], 'contact');

    $html = livePreview(page([]), [...formValues(), 'related' => ['contact-id']])->assertOk()->getContent();

    expect(hiddenPaths($html))->toMatchArray(['Say hello.' => 'related.0.intro']);
});

it('keeps grid rows with an enabled column of false, which templates still get', function () {
    $values = formValues();
    $values['page_builder'][1]['items'][0]['enabled'] = false;

    expect(hiddenPaths(livePreview(page([]), $values)->getContent())['Why?'])->toBe('page_builder.faq-1.items.q-1.question');
});

it('marks related items once when a process serves the preview twice', function () {
    // The repository keeps its substitutions for the rest of a test, like a process that serves several requests.
    $url = startLivePreview(page([]), relatedValues())['url'];

    expect($this->get($url)->getContent())->toBe($this->get($url)->getContent());

    // The copy of the first preview is what the repository hands out now; its markers must not carry over.
    config(['statamic.better-live-preview.ignore_handles' => ['intro']]);

    expect($this->get(startLivePreview(page([]), relatedValues())['url'])->getContent())->toContain('<span>Who we are.</span>');
});

it('leaves the stored related items clean', function () {
    livePreview(page([]), relatedValues())->assertOk();

    // The repository keeps the substituted copies for the rest of a test; the store holds the originals.
    $stored = Stache::store('entries')->store('pages')->getItem('about-id');

    expect($stored->data()->all())->toBe(['title' => 'About us', 'intro' => 'Who we are.', 'role' => 'Founder', 'features' => ['Small team']])
        ->and($stored->supplements()->all())->toBe([])
        ->and(file_get_contents($this->about->path()))->not->toMatch(HIDDEN_CHARACTERS);
});

it('drops the substituted items when Octane hands a request a copy of the app', function () {
    livePreview(page([]), relatedValues())->assertOk();
    // An app that resolved the repository while booting: Octane's copies would all share it.
    expect($this->get('/about')->getContent())->toMatch(HIDDEN_CHARACTERS);

    // Octane's event, by name as the listener is registered; Octane isn't installed here.
    event('Laravel\Octane\Events\RequestReceived', [(object) ['sandbox' => app()]]);

    expect($this->get('/about')->getContent())->toContain('About us')->not->toMatch(HIDDEN_CHARACTERS)
        ->and($this->get('/home')->getContent())->not->toMatch(HIDDEN_CHARACTERS);
});

it('marks related items only in Live Preview requests', function () {
    page(relatedValues());

    expect($this->get('/home')->assertOk()->getContent())->toContain('About us')->not->toMatch(HIDDEN_CHARACTERS);
});

it('leaves related items alone when the editor switches it off', function () {
    $html = livePreview(page([]), relatedValues(), ['better_live_preview' => false])->getContent();

    expect($html)->toContain('<li>About us<span>Who we are.</span><em>Founder</em><b>Small team</b></li>')->not->toMatch(HIDDEN_CHARACTERS);
});

it('marks related items in REST and GraphQL responses with headless on, and maps them in the headless config', function () {
    config(['statamic.better-live-preview.headless' => true]);
    $token = startLivePreview(page([]), relatedValues())['token'];

    $rest = $this->getJson('/api/collections/pages/entries/home-id?token='.$token)->assertOk()->json('data');
    $graphQl = $this->postJson('/graphql', ['query' => '{ entry(id: "home-id") { ... on Entry_Pages_Page { related { title } } } }'], ['X-Statamic-Token' => $token])
        ->assertOk()->json('data.entry.related');
    $map = $this->getJson(cp_route('better-live-preview.config', ['token' => $token]))->assertOk()->json('map');

    expect(hiddenPaths($rest['related'][0]['title']))->toBe(['About us' => 'related.0.title'])
        ->and($rest['tags'][0]['title'])->toBe('News')
        ->and(hiddenPaths($graphQl[0]['title']))->toBe(['About us' => 'related.0.title'])
        ->and($map['sets']['related.0'])->toBe(['label' => 'About us', 'type' => '', 'parent' => 'related']);
});
