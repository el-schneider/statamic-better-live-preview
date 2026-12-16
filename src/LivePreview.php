<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview;

use ElSchneider\BetterLivePreview\Http\Middleware\EncodeLivePreview;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Illuminate\Routing\Router;
use Rebing\GraphQL\GraphQLController;
use Statamic\Contracts\Tokens\Token;
use Statamic\CP\LivePreview as CoreLivePreview;
use Statamic\Entries\Entry;
use Statamic\Facades\Blink;
use Statamic\Taxonomies\LocalizedTerm;

use function array_filter;
use function array_values;
use function in_array;
use function is_array;
use function is_object;
use function method_exists;

/**
 * Core hands the previewed item to the frontend through this class: the Live Preview token
 * handler calls item() and substitutes the result into the Stache for the current request.
 * Encoding happens on that per-request copy only, so nothing reaches storage, caches or
 * other requests.
 *
 * @phpstan-import-type FieldMap from PreviewEncoder
 */
final class LivePreview extends CoreLivePreview
{
    /** Request attribute with the encoded item and its field map; its presence enables the overlay. */
    public const ATTRIBUTE = 'better-live-preview';

    /** Live Preview extra (toolbar input) the CP toggle writes to. */
    public const TOGGLE = 'better_live_preview';

    /**
     * Encodes a copy: with a non-serializing cache store (array, Octane) the cached item is the
     * very object the CP request created, which may be the Stache's own instance.
     *
     * @return array{Entry|LocalizedTerm, FieldMap, list<Entry>} the item, its field map and encoded copies of its related entries
     */
    public static function encode(Entry|LocalizedTerm $item): array
    {
        $item = clone $item;
        $ignoredHandles = config('statamic.better-live-preview.ignore_handles');
        [$fields, $related] = PreviewEncoder::encode($item, is_array($ignoredHandles) ? array_values(array_filter($ignoredHandles, is_string(...))) : []);

        return [$item, $fields, $related];
    }

    public function item(Token $token): mixed
    {
        $request = request();

        if ($request->attributes->has(self::ATTRIBUTE)) {
            return $request->attributes->get(self::ATTRIBUTE)['item'];
        }

        $item = parent::item($token);

        if ((! $item instanceof Entry && ! $item instanceof LocalizedTerm) || ! $this->shouldEncode($request, $item)) {
            return $item;
        }

        // Single entries fields keep the entry they first augmented to for the request: before encoding, from middleware
        // (core's key has no site), and after, the original rather than the copy.
        Blink::flushStartingWith('entries-augment-');
        [$item, $fields, $related] = self::encode($item);
        $request->attributes->set(self::ATTRIBUTE, ['item' => $item, 'fields' => $fields]);

        // As core's token handler does with the previewed item: queries of this request find the copies.
        foreach ($related as $copy) {
            // The repository contract has no substitute(); Stache and Eloquent repositories do.
            $repository = $copy->repository();

            if (is_object($repository) && method_exists($repository, 'substitute')) {
                $repository->substitute($copy);
            }
        }

        Blink::flushStartingWith('entries-augment-');

        return $item;
    }

    private function shouldEncode(Request $request, Entry|LocalizedTerm $item): bool
    {
        if (! config('statamic.better-live-preview.enabled', true)) {
            return false;
        }

        // API and GraphQL requests also run the token handler; their responses stay clean unless the site opts in.
        if (! $this->encodesRoute($request->route())) {
            return false;
        }

        $extras = $item->getSupplement('live_preview');

        return ! is_array($extras) || ($extras[self::TOGGLE] ?? true) !== false;
    }

    /** Site pages, routes with the opt-in middleware and, with `headless` on, core's REST and GraphQL routes. */
    private function encodesRoute(?Route $route): bool
    {
        if ($route === null) {
            return false;
        }

        // Resolved like the router does, so groups and withoutMiddleware() count.
        if (in_array('statamic.web', $route->gatherMiddleware(), true) || in_array(EncodeLivePreview::class, app(Router::class)->gatherRouteMiddleware($route), true)) {
            return true;
        }

        // Core finds its GraphQL route by the same action to add the token handler.
        return config('statamic.better-live-preview.headless', false)
            && ($route->named('statamic.api.*') || $route->getActionName() === GraphQLController::class.'@query');
    }
}
