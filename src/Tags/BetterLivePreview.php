<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview\Tags;

use ElSchneider\BetterLivePreview\LivePreview;
use Statamic\Tags\Tags;

use function array_filter;
use function array_values;

/**
 * `{{ blp:members }}`, `{{ editable:members }}` or `{{ better_live_preview:members }}`: makes an element
 * without a marker clickable in Live Preview.
 */
final class BetterLivePreview extends Tags
{
    public const ALIASES = ['blp', 'editable'];

    /**
     * Only names no one took: core and the site's tags register first, and theirs must keep working.
     *
     * @return list<string>
     */
    public static function aliases(): array
    {
        $taken = app('statamic.extensions')[Tags::class] ?? collect();

        return array_values(array_filter(self::ALIASES, fn (string $alias): bool => $taken->get($alias, self::class) === self::class));
    }

    /** The field handle, or a full path, is the method: `{{ blp:members }}`. */
    public function wildcard(string $handle): string
    {
        return LivePreview::fieldAttribute($handle);
    }

    /** For a handle computed in the template: `{{ blp :handle="…" }}`. */
    public function index(): string
    {
        return LivePreview::fieldAttribute((string) $this->params->get('handle'));
    }
}
