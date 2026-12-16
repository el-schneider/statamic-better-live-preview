<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview;

use ElSchneider\BetterLivePreview\Http\Middleware\EncodeLivePreview;
use ElSchneider\BetterLivePreview\Http\Middleware\InjectOverlay;
use Illuminate\Container\Container;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Event;
use Statamic\Contracts\Entries\EntryRepository;
use Statamic\CP\LivePreview as CoreLivePreview;
use Statamic\Facades\Entry;
use Statamic\Providers\AddonServiceProvider;

final class ServiceProvider extends AddonServiceProvider
{
    // Config lives in config/statamic/better-live-preview.php like core's; strings are JSON translations.
    protected $config = false;

    protected $translations = false;

    protected $middlewareGroups = [
        'statamic.web' => [InjectOverlay::class],
    ];

    protected $vite = [
        'input' => ['resources/js/cp.ts'],
        'publicDirectory' => 'resources/dist',
    ];

    public function register(): void
    {
        parent::register();

        $this->mergeConfigFrom(__DIR__.'/../config/statamic/better-live-preview.php', 'statamic.better-live-preview');

        // Core has no hook between reading the Live Preview item and rendering it. The token
        // handler gets the item through the real-time facade Facades\Statamic\CP\LivePreview.
        $this->app->singleton(CoreLivePreview::class, LivePreview::class);
    }

    public function bootAddon(): void
    {
        $this->publishes([
            __DIR__.'/../config/statamic/better-live-preview.php' => config_path('statamic/better-live-preview.php'),
        ], 'better-live-preview-config');

        $this->loadJsonTranslationsFrom(__DIR__.'/../lang');

        // Also while disabled: routes that name the alias must still resolve.
        $this->app->make(Router::class)->aliasMiddleware(EncodeLivePreview::ALIAS, EncodeLivePreview::class);

        if (! config('statamic.better-live-preview.enabled', true)) {
            return;
        }

        // Octane serves each request from a copy of the booted app. A repository resolved while it
        // booted would keep the substituted Live Preview items (core's and the related copies) for
        // every later request. Listened for by name, as core does, since Octane isn't necessarily installed.
        Event::listen('Laravel\Octane\Events\RequestReceived', function (object $event): void {
            if (isset($event->sandbox) && $event->sandbox instanceof Container) {
                $event->sandbox->forgetInstance(EntryRepository::class);
                Entry::clearResolvedInstance(EntryRepository::class);
            }
        });

        // Live Preview toolbar inputs are core's extension point; the value travels as a `live_preview` extra.
        config([
            'statamic.live_preview.inputs.'.LivePreview::TOGGLE => 'better-live-preview-toggle',
            'statamic.live_preview.inputs.better_live_preview_follow' => 'better-live-preview-follow-toggle',
        ]);
    }
}
