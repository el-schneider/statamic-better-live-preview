<?php

declare(strict_types=1);

use ElSchneider\BetterLivePreview\Stega;

// The fixture is the contract with the JavaScript side: resources/js/stega.test.ts decodes
// the same string with @vercel/stega and with the overlay's decoder.
it('encodes in the format of @vercel/stega', function () {
    $fixture = json_decode(file_get_contents(__DIR__.'/../__fixtures__/stega.json'), true);

    expect(Stega::encode($fixture['payload']))->toBe($fixture['encoded']);
});

it('tells prose from values templates use as data', function (string $value, bool $prose) {
    expect(Stega::isProse($value))->toBe($prose);
})->with([
    ['Fresh ideas, served daily', true],
    ['Mehr erfahren', true],
    ['Tipp: lies das', true],
    ['', false],
    ['   ', false],
    ['42', false],
    ['3.5', false],
    ['https://example.com/page', false],
    ['/about', false],
    ['#contact', false],
    ['mailto:hello@example.com', false],
    ['hello@example.com', false],
    ['2026-12-24', false],
    ['24.12.2026', false],
    ['2026-12-24T10:00:00Z', false],
]);
