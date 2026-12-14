<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Storage;
use Statamic\Facades\AssetContainer;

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

it('marks responses of routes with the middleware', function () {
    $token = startLivePreview(page([]), formValues())['token'];

    $title = $this->getJson('/frontend/marked/home-id?token='.$token)->assertOk()->json('title');

    expect(hiddenPaths($title))->toBe(['Welcome' => 'title']);
});

it('leaves other routes of the api group clean', function () {
    $token = startLivePreview(page([]), formValues())['token'];

    $this->getJson('/frontend/unmarked/home-id?token='.$token)->assertOk()->assertExactJson(['title' => 'Welcome']);
});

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
