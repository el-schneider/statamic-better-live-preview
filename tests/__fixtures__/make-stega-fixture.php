<?php

declare(strict_types=1);

// Writes stega.json, the encoding contract between src/Stega.php and resources/js/stega.ts.
// Run after changing the encoder: php tests/__fixtures__/make-stega-fixture.php

use ElSchneider\BetterLivePreview\Stega;

require __DIR__.'/../../vendor/autoload.php';

$payload = ['path' => 'seiten.überblick-1.titel'];

file_put_contents(__DIR__.'/stega.json', json_encode(
    ['payload' => $payload, 'encoded' => Stega::encode($payload)],
    JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES,
)."\n");
