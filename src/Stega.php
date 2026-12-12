<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview;

use function filter_var;
use function json_encode;
use function preg_match;
use function preg_replace;
use function str_repeat;
use function strlen;
use function trim;
use function unpack;

/**
 * Hides JSON in zero-width characters, in the format of @vercel/stega's vercelStegaEncode():
 * four U+200B as a prefix, then every UTF-8 byte of the JSON as four base-4 digits.
 */
final class Stega
{
    private const DIGITS = ["\u{200B}", "\u{200C}", "\u{200D}", "\u{FEFF}"];

    /**
     * @param  array<string, string>  $payload
     */
    public static function encode(array $payload): string
    {
        $json = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $hidden = str_repeat(self::DIGITS[0], 4);

        foreach (unpack('C*', $json) ?: [] as $byte) {
            $hidden .= self::DIGITS[$byte >> 6 & 3].self::DIGITS[$byte >> 4 & 3].self::DIGITS[$byte >> 2 & 3].self::DIGITS[$byte & 3];
        }

        return $hidden;
    }

    /** Removes every payload: a prefix and the digits after it. */
    public static function strip(string $value): string
    {
        return (string) preg_replace('/\x{200B}{4}[\x{200B}\x{200C}\x{200D}\x{FEFF}]*/u', '', $value);
    }

    /**
     * Whether a string reads as prose. Templates use the other kind (numbers, dates, URLs,
     * e-mail addresses, hex colours) in attributes, comparisons and arithmetic, where a payload breaks them.
     */
    public static function isProse(string $value): bool
    {
        $value = trim($value);

        if ($value === '' || is_numeric($value)) {
            return false;
        }

        if (preg_match('~^(?:[a-z][a-z0-9+.-]*:|/|#|\?|\./|\.\./)\S*$~i', $value) === 1) {
            return false;
        }

        if (filter_var($value, FILTER_VALIDATE_EMAIL) !== false) {
            return false;
        }

        // ISO-like dates and times (2026-12-24, 24.12.2026, 12/24/2026 10:00).
        if (strlen($value) <= 32 && preg_match('~^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?.*)?$~', $value) === 1) {
            return false;
        }

        return true;
    }
}
