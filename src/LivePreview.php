<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview;

use Illuminate\Http\Request;
use Statamic\Contracts\Tokens\Token;
use Statamic\CP\LivePreview as CoreLivePreview;
use Statamic\Entries\Entry;
use Statamic\Taxonomies\LocalizedTerm;

use function array_filter;
use function array_values;
use function in_array;
use function is_array;

/**
 * Core hands the previewed item to the frontend through this class: the Live Preview token
 * handler calls item() and substitutes the result into the Stache for the current request.
 * Encoding happens on that per-request copy only, so nothing reaches storage, caches or
 * other requests.
 */
final class LivePreview extends CoreLivePreview
{
    /** Request attribute with the encoded item and its field map; its presence enables the overlay. */
    public const ATTRIBUTE = 'better-live-preview';

    /** Live Preview extra (toolbar input) the CP toggle writes to. */
    public const TOGGLE = 'better_live_preview';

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

        // With a non-serializing cache store (array, Octane) the cached item is the very object
        // the CP request created, which may be the Stache's own instance. Encode a copy.
        $item = clone $item;
        $ignoredHandles = config('statamic.better-live-preview.ignore_handles');
        $fields = PreviewEncoder::encode($item, is_array($ignoredHandles) ? array_values(array_filter($ignoredHandles, is_string(...))) : []);
        $request->attributes->set(self::ATTRIBUTE, ['item' => $item, 'fields' => $fields]);

        return $item;
    }

    private function shouldEncode(Request $request, Entry|LocalizedTerm $item): bool
    {
        if (! config('statamic.better-live-preview.enabled', true)) {
            return false;
        }

        // API and GraphQL requests also run the token handler; only HTML pages get the overlay.
        if (! in_array('statamic.web', $request->route()?->gatherMiddleware() ?? [], true)) {
            return false;
        }

        $extras = $item->getSupplement('live_preview');

        return ! is_array($extras) || ($extras[self::TOGGLE] ?? true) !== false;
    }
}
