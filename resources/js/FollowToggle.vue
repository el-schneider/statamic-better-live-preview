<script setup lang="ts">
import { Button } from '@statamic/cms/ui';
import { preview } from './store';

// A Live Preview toolbar input that never emits: following focus is a CP-only setting
// and must not refresh the preview.
function toggle() {
    preview.follow = !preview.follow;
    localStorage.setItem('statamic.better-live-preview.follow', String(preview.follow));
}
</script>

<template>
    <Button
        size="sm"
        icon="focus"
        :variant="preview.follow ? 'pressed' : 'default'"
        :aria-pressed="preview.follow"
        v-tooltip="__('Scroll the preview to the field you are editing.')"
        @click="toggle"
    >
        {{ __('Follow focus') }}
    </Button>
</template>
