<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview\Http\Middleware;

use Closure;
use ElSchneider\BetterLivePreview\LivePreview;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Vite;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

use function file_get_contents;
use function htmlspecialchars;
use function is_array;
use function is_string;
use function json_decode;
use function json_encode;
use function str_contains;
use function strripos;
use function substr_replace;

/**
 * Adds the overlay script and the field map to HTML pages rendered for an encoded Live Preview item.
 */
final class InjectOverlay
{
    private const ENTRY = 'resources/js/overlay.ts';

    public function handle(Request $request, Closure $next): SymfonyResponse
    {
        $response = $next($request);
        $preview = $request->attributes->get(LivePreview::ATTRIBUTE);

        if (! is_array($preview) || ! $response instanceof Response || ! str_contains((string) $response->headers->get('Content-Type'), 'text/html')) {
            return $response;
        }

        $html = (string) $response->getContent();

        if (($position = strripos($html, '</body>')) === false) {
            return $response;
        }

        $nonce = Vite::cspNonce();
        $nonceAttribute = is_string($nonce) ? ' nonce="'.htmlspecialchars($nonce).'"' : '';
        $map = json_encode($preview['fields'], JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        $tags = '<script type="application/json" id="better-live-preview-fields">'.$map.'</script>'
            .'<script type="module"'.$nonceAttribute.'>'.self::script().'</script>';

        $response->setContent(substr_replace($html, $tags, $position, 0));

        return $response;
    }

    /**
     * The built overlay is a self-contained module, inlined so it works on every site domain
     * without publishing assets.
     */
    private static function script(): string
    {
        $directory = __DIR__.'/../../../resources/dist/build/';
        $manifest = json_decode((string) file_get_contents($directory.'manifest.json'), true);
        $file = is_array($manifest) ? ($manifest[self::ENTRY]['file'] ?? null) : null;

        if (! is_string($file) || ($script = file_get_contents($directory.$file)) === false) {
            throw new RuntimeException('The Better Live Preview overlay is not built. Run `npm run build`.');
        }

        return $script;
    }
}
