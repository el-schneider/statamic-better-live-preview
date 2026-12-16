<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview\Tags;

use ElSchneider\BetterLivePreview\LivePreview;
use Statamic\Tags\Tags;

final class BetterLivePreview extends Tags
{
    /** `{{ better_live_preview:field handle="image" }}`: makes an element without a marker clickable in Live Preview. */
    public function field(): string
    {
        return LivePreview::fieldAttribute((string) $this->params->get('handle'));
    }
}
