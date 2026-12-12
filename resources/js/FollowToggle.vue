<script setup lang="ts">
import { Label, Switch } from '@statamic/cms/ui';
import { useId } from 'vue';
import { preview } from './store';

// A Live Preview toolbar input that never emits: following focus is a CP-only setting
// and must not refresh the preview. Without Inspect there is no overlay to follow focus with.
const id = useId();

function update(value: boolean) {
    preview.follow = value;
    localStorage.setItem('statamic.better-live-preview.follow', String(value));
}
</script>

<template>
    <div class="flex items-center gap-2 px-1.5" v-tooltip="__('Scroll the preview to the field you are editing.')">
        <Switch
            :id="id"
            size="sm"
            :aria-labelledby="`${id}-label`"
            :model-value="preview.follow && preview.inspect"
            :disabled="!preview.inspect"
            @update:model-value="update"
        />
        <Label
            :id="`${id}-label`"
            :for="id"
            :text="__('Follow focus')"
            class="whitespace-nowrap"
            :class="preview.inspect ? 'cursor-pointer' : 'opacity-50'"
        />
    </div>
</template>
