<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview\Http\Middleware;

use Closure;
use ElSchneider\BetterLivePreview\LivePreview;
use ElSchneider\BetterLivePreview\PreviewEncoder;
use ElSchneider\BetterLivePreview\Stega;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Vite;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

use function file_get_contents;
use function htmlspecialchars;
use function is_array;
use function is_file;
use function is_string;
use function json_decode;
use function json_encode;
use function preg_match;
use function str_contains;
use function strripos;
use function substr_replace;
use function trim;

/**
 * Adds the overlay script and the field map to HTML pages rendered for an encoded Live Preview
 * item, and strips the payloads from any other response for it.
 *
 * @phpstan-import-type FieldMap from PreviewEncoder
 */
final class InjectOverlay
{
    private const ENTRY = 'resources/js/overlay-inline.ts';

    /** The default outline: a blue that reads on light and dark backgrounds, no halo. */
    private const OUTLINE = ['color' => '#2563eb', 'labelColor' => '#ffffff', 'offset' => 3];

    /** The built overlay, read once per process: it changes only with a deployment. */
    private static ?string $script = null;

    /**
     * What the overlay needs: the field map and the outline style. Headless previews fetch it from the CP.
     *
     * @param  FieldMap  $fields
     * @return array{map: array{ref: string, fields: object, sets: object}, outline: array{color: string, labelColor: string, haloColor: ?string, offset: int}}
     */
    public static function config(array $fields): array
    {
        return [
            // Objects, so an item without sets still encodes `sets` as {}.
            'map' => ['ref' => $fields['ref'], 'fields' => (object) $fields['fields'], 'sets' => (object) $fields['sets']],
            'outline' => self::outline(config('statamic.better-live-preview.outline')),
        ];
    }

    public function handle(Request $request, Closure $next): SymfonyResponse
    {
        $response = $next($request);
        $preview = $request->attributes->get(LivePreview::ATTRIBUTE);

        if (! is_array($preview) || ! $response instanceof Response) {
            return $response;
        }

        $html = (string) $response->getContent();
        $isHtml = str_contains((string) $response->headers->get('Content-Type'), 'text/html');

        if (! $isHtml || ($position = strripos($html, '</body>')) === false) {
            // Feeds, JSON and HTML fragments get no overlay to strip the payloads.
            $response->setContent(Stega::strip($html));

            return $response;
        }

        $nonce = Vite::cspNonce();
        $nonceAttribute = is_string($nonce) ? ' nonce="'.htmlspecialchars($nonce).'"' : '';
        $config = json_encode(
            self::config($preview['fields']),
            JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR,
        );

        $tags = '<script type="application/json" id="better-live-preview-config">'.$config.'</script>'
            .'<script type="module"'.$nonceAttribute.'>'.self::script().'</script>';

        $response->setContent(substr_replace($html, $tags, $position, 0));

        return $response;
    }

    /**
     * The overlay writes these values into its stylesheet, so only plain colours and a pixel
     * offset get through; anything else falls back to the default.
     *
     * @return array{color: string, labelColor: string, haloColor: ?string, offset: int}
     */
    private static function outline(mixed $config): array
    {
        $config = is_array($config) ? $config : [];
        $offset = $config['offset'] ?? null;

        return [
            'color' => self::color($config['color'] ?? null) ?? self::OUTLINE['color'],
            'labelColor' => self::color($config['label_color'] ?? null) ?? self::OUTLINE['labelColor'],
            'haloColor' => self::color($config['halo_color'] ?? null),
            'offset' => is_int($offset) && $offset >= 0 && $offset <= 12 ? $offset : self::OUTLINE['offset'],
        ];
    }

    /** A hex colour, a colour name or a colour function with plain arguments; null otherwise. */
    private static function color(mixed $value): ?string
    {
        $pattern = '~^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([0-9a-z.,%\s/+-]+\))$~i';

        return is_string($value) && preg_match($pattern, trim($value)) === 1 ? trim($value) : null;
    }

    /**
     * The built overlay is a self-contained module, inlined so it works on every site domain
     * without publishing assets.
     */
    private static function script(): string
    {
        if (self::$script !== null) {
            return self::$script;
        }

        $directory = __DIR__.'/../../../resources/dist/build/';
        $manifest = is_file($directory.'manifest.json') ? json_decode((string) file_get_contents($directory.'manifest.json'), true) : null;
        $file = is_array($manifest) ? ($manifest[self::ENTRY]['file'] ?? null) : null;

        if (! is_string($file) || ! is_file($directory.$file) || ($script = file_get_contents($directory.$file)) === false) {
            throw new RuntimeException('The Better Live Preview overlay is not built. Run `npm run build`.');
        }

        return self::$script = $script;
    }
}
