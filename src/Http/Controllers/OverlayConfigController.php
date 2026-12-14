<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview\Http\Controllers;

use ElSchneider\BetterLivePreview\Http\Middleware\InjectOverlay;
use ElSchneider\BetterLivePreview\LivePreview;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Statamic\Contracts\Tokens\TokenRepository;
use Statamic\CP\LivePreview as CoreLivePreview;
use Statamic\Entries\Entry;
use Statamic\Http\Controllers\CP\CpController;
use Statamic\Taxonomies\LocalizedTerm;
use Statamic\Tokens\Handlers\LivePreview as LivePreviewHandler;

/**
 * The overlay config for a headless preview. Its frontend fetches the content from the API and
 * has no page to inject the config into, so the CP fetches it here for the editor and posts
 * it to the preview frame.
 */
final class OverlayConfigController extends CpController
{
    public function __invoke(Request $request): JsonResponse
    {
        // The addon registers its CP routes even while disabled.
        abort_unless(config('statamic.better-live-preview.enabled', true), 404);

        $token = app(TokenRepository::class)->find($request->string('token')->toString());
        $item = $token?->handler() === LivePreviewHandler::class ? app(CoreLivePreview::class)->item($token) : null;

        if (! $item instanceof Entry && ! $item instanceof LocalizedTerm) {
            abort(404);
        }

        // The token is only as secret as the preview URL; the map holds the blueprint's labels.
        $this->authorize('view', $item);

        [, $fields] = LivePreview::encode($item);

        return response()->json(InjectOverlay::config($fields));
    }
}
