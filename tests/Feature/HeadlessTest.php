<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Statamic\Facades\AssetContainer;
use Statamic\Facades\Role;
use Statamic\Facades\Token;
use Statamic\Facades\User as Users;

beforeEach(function () {
    Storage::fake('assets', ['url' => '/assets']);
    AssetContainer::make('assets')->disk('assets')->save();
    config(['statamic.better-live-preview.headless' => true]);
});

function graphQlTitle(string $token = ''): string
{
    return test()->postJson('/graphql', ['query' => '{ entry(id: "home-id") { title } }'], $token === '' ? [] : ['X-Statamic-Token' => $token])
        ->assertOk()
        ->json('data.entry.title');
}

it('marks REST API responses for Live Preview requests', function () {
    $token = startLivePreview(page([]), formValues())['token'];

    $data = $this->getJson('/api/collections/pages/entries/home-id?token='.$token)->assertOk()->json('data');

    expect(hiddenPaths($data['title']))->toBe(['Welcome' => 'title'])
        ->and(hiddenPaths($data['page_builder'][0]['heading']))->toBe(['Hello there' => 'page_builder.hero-1.heading']);
});

it('marks GraphQL responses for Live Preview requests', function () {
    $token = startLivePreview(page([]), formValues())['token'];

    expect(hiddenPaths(graphQlTitle($token)))->toBe(['Welcome' => 'title']);
});

it('marks responses of routes with the middleware, also through a middleware group', function (string $route) {
    $token = startLivePreview(page([]), formValues())['token'];

    $title = $this->getJson("/frontend/{$route}/home-id?token=".$token)->assertOk()->json('title');

    expect(hiddenPaths($title))->toBe(['Welcome' => 'title']);
})->with(['marked', 'grouped']);

it('leaves routes without the middleware clean', function (string $route) {
    $token = startLivePreview(page([]), formValues())['token'];

    $this->getJson("/frontend/{$route}/home-id?token=".$token)->assertOk()->assertExactJson(['title' => 'Welcome']);
})->with(['unmarked', 'excluded']);

it('leaves API responses without a token clean', function () {
    page(formValues());

    $this->getJson('/api/collections/pages/entries/home-id')->assertOk()->assertJsonPath('data.title', 'Welcome');
    $this->getJson('/frontend/marked/home-id')->assertOk()->assertExactJson(['title' => 'Welcome']);
    expect(graphQlTitle())->toBe('Welcome');
});

it('leaves core API responses clean with headless off', function () {
    config(['statamic.better-live-preview.headless' => false]);
    $token = startLivePreview(page([]), formValues())['token'];

    $this->getJson('/api/collections/pages/entries/home-id?token='.$token)->assertOk()->assertJsonPath('data.title', 'Welcome');
    expect(graphQlTitle($token))->toBe('Welcome');
});

it('serves the overlay config for a headless preview to editors who may view the item', function () {
    $token = startLivePreview(page([]), formValues())['token'];
    Role::make('viewer')->permissions(['access cp', 'view pages entries'])->save();
    $this->actingAs(tap(Users::make()->email('viewer@example.com')->assignRole('viewer'))->save());

    $config = headlessConfig($token)->assertOk()->json();

    expect($config['map']['ref'])->toBe('entry::home-id')
        ->and($config['map']['fields']['page_builder.hero-1.heading'])->toBe(['label' => 'Heading', 'type' => 'text', 'set' => 'page_builder.hero-1'])
        ->and($config['map']['sets']['body.callout-1'])->toMatchArray(['label' => 'Callout', 'parent' => 'body'])
        ->and($config['outline'])->toBe(['color' => '#2563eb', 'labelColor' => '#ffffff', 'haloColor' => null, 'offset' => 3]);
});

it('keeps the overlay config from guests and editors who may not view the item', function () {
    $token = startLivePreview(page([]), formValues())['token'];
    auth()->logout();

    headlessConfig($token)->assertUnauthorized();

    Role::make('author')->permissions(['access cp', 'view articles entries'])->save();
    $this->actingAs(tap(Users::make()->email('author@example.com')->assignRole('author'))->save());

    headlessConfig($token)->assertForbidden();
});

it('serves no overlay config for unknown tokens or tokens of other kinds', function () {
    $entry = page([]);
    startLivePreview($entry, formValues());
    $other = Token::make(null, 'App\Tokens\Handler');
    $other->save();
    // Even with an item where Live Preview keeps its items.
    Cache::put('statamic.live-preview.'.$other->token(), $entry);

    headlessConfig('unknown')->assertNotFound();
    headlessConfig('')->assertNotFound();
    headlessConfig($other->token())->assertNotFound();
});

it('serves no overlay config when disabled in the config', function () {
    $token = startLivePreview(page([]), formValues())['token'];
    config(['statamic.better-live-preview.enabled' => false]);

    headlessConfig($token)->assertNotFound();
});

/** The overlay config cp.ts fetches for a headless preview. */
function headlessConfig(string $token): TestResponse
{
    return test()->getJson(cp_route('better-live-preview.config', ['token' => $token]));
}
