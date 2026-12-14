<?php

declare(strict_types=1);

use ElSchneider\BetterLivePreview\Http\Controllers\OverlayConfigController;
use Illuminate\Support\Facades\Route;

// cp.ts requests this path for headless previews.
Route::get('better-live-preview/config', OverlayConfigController::class)->name('better-live-preview.config');
