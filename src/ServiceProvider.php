<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview;

use ElSchneider\BetterLivePreview\Http\Middleware\EncodeLivePreview;
use ElSchneider\BetterLivePreview\Http\Middleware\InjectOverlay;
use ElSchneider\BetterLivePreview\Tags\BetterLivePreview as BetterLivePreviewTag;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Blade;
use Statamic\CP\LivePreview as CoreLivePreview;
use Statamic\Fields\FieldtypeRepository;
use Statamic\Providers\AddonServiceProvider;
use Statamic\Statamic;

use function array_key_exists;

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

        // Compiled views are shared between requests: the check runs when the view renders. Like the tag's
        // aliases, the short names only when no one took them.
        foreach (['betterLivePreview', ...BetterLivePreviewTag::ALIASES] as $name) {
            if (! array_key_exists($name, Blade::getCustomDirectives())) {
                Blade::directive($name, fn (string $handle) => '<?php echo \\'.LivePreview::class.'::fieldAttribute('.$handle.'); ?>');
            }
        }

        // Show in preview for every fieldtype, addons' included; read per request, after all of them registered.
        Statamic::provideToScript(['betterLivePreview' => fn () => ['fieldtypes' => app(FieldtypeRepository::class)->handles()->values()->all()]]);

        if (! config('statamic.better-live-preview.enabled', true)) {
            return;
        }

        // Live Preview toolbar inputs are core's extension point; the value travels as a `live_preview` extra.
        config([
            'statamic.live_preview.inputs.'.LivePreview::TOGGLE => 'better-live-preview-toggle',
            'statamic.live_preview.inputs.better_live_preview_follow' => 'better-live-preview-follow-toggle',
        ]);
    }
}
