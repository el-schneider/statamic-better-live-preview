<script setup lang="ts">
import { Button } from '@statamic/cms/ui';
import { onMounted, ref } from 'vue';
import { forgetPreview } from './store';

// A Live Preview toolbar input: its value travels with every preview request as the
// `better_live_preview` extra, so switching it off also skips the work on the server.
const props = defineProps<{ value?: boolean }>();
const emit = defineEmits<{ input: [value: boolean] }>();

const storageKey = 'statamic.better-live-preview.enabled';
const enabled = ref(props.value ?? localStorage.getItem(storageKey) !== 'false');

onMounted(() => {
    // Unset means on; only an editor's earlier "off" needs to reach the server.
    if (!enabled.value && props.value === undefined) emit('input', false);
});

function toggle() {
    enabled.value = !enabled.value;
    localStorage.setItem(storageKey, String(enabled.value));
    // The next preview has no overlay and sends no paths.
    if (!enabled.value) forgetPreview();
    emit('input', enabled.value);
}
</script>

<template>
    <Button
        size="sm"
        icon="cursor-click"
        :variant="enabled ? 'pressed' : 'default'"
        :aria-pressed="enabled"
        v-tooltip="
            __(
                'Click text or images in the preview to jump to their field. Hold Alt (⌥) to select the surrounding set.',
            )
        "
        @click="toggle"
    >
        {{ __('Inspect') }}
    </Button>
</template>
