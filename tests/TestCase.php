<?php

declare(strict_types=1);

namespace Tests;

use ElSchneider\BetterLivePreview\ServiceProvider;
use Illuminate\Support\Facades\Route;
use Statamic\Facades\Entry;
use Statamic\Testing\AddonTestCase;
use Statamic\Testing\Concerns\PreventsSavingStacheItemsToDisk;

abstract class TestCase extends AddonTestCase
{
    use PreventsSavingStacheItemsToDisk;

    protected string $addonServiceProvider = ServiceProvider::class;

    protected function setUp(): void
    {
        parent::setUp();

        // AddonTestCase wipes the fake Stache directory only in tearDown; a killed run leaves it behind.
        $this->deleteFakeStacheDirectory();
    }

    protected function getEnvironmentSetUp($app): void
    {
        parent::getEnvironmentSetUp($app);

        $app['config']->set('statamic.system.blueprints_path', __DIR__.'/__fixtures__/blueprints');
        $app['config']->set('statamic.editions.pro', true);
        $app['config']->set('statamic.users.repositories.file.paths.roles', __DIR__.'/__fixtures__/dev-null/roles.yaml');
        $app['config']->set('statamic.api.enabled', true);
        $app['config']->set('statamic.api.resources.collections', true);
        $app['config']->set('statamic.graphql.enabled', true);
        $app['config']->set('statamic.graphql.resources.collections', true);
        $app['config']->set('view.paths', [__DIR__.'/__fixtures__/views']);

        // A headless frontend's own endpoints in the `api` group, which runs core's token handler.
        // Registered before booting, so Statamic's catch-all route comes after them.
        $app->booting(function () {
            $title = fn (string $id) => ['title' => (string) Entry::find($id)?->augmentedValue('title')];
            Route::middleware(['api', 'better-live-preview'])->get('frontend/marked/{id}', $title);
            Route::middleware('api')->get('frontend/unmarked/{id}', $title);
            Route::middlewareGroup('frontend', ['api', 'better-live-preview']);
            Route::middleware('frontend')->get('frontend/grouped/{id}', $title);
            Route::middleware(['api', 'better-live-preview'])->group(function () use ($title) {
                Route::get('frontend/excluded/{id}', $title)->withoutMiddleware('better-live-preview');
            });
        });
    }
}
