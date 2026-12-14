<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Opts a route in to field markers in its Live Preview responses, for headless frontends that
 * fetch content from their own endpoints. The token handler runs before route middleware and
 * checks the route for this one, so it has nothing left to do itself.
 */
final class EncodeLivePreview
{
    public const ALIAS = 'better-live-preview';

    public function handle(Request $request, Closure $next): Response
    {
        return $next($request);
    }
}
