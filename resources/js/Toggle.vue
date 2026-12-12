<script setup lang="ts">
import { Label, Switch } from '@statamic/cms/ui';
import { onMounted, ref, useId } from 'vue';
import { forgetPreview } from './store';

// A Live Preview toolbar input: its value travels with every preview request as the
// `better_live_preview` extra, so switching it off also skips the work on the server.
const props = defineProps<{ value?: boolean }>();
const emit = defineEmits<{ input: [value: boolean] }>();

const id = useId();
const storageKey = 'statamic.better-live-preview.enabled';
const enabled = ref(props.value ?? localStorage.getItem(storageKey) !== 'false');

onMounted(() => {
    // Unset means on; only an editor's earlier "off" needs to reach the server.
    if (!enabled.value && props.value === undefined) emit('input', false);
});

function update(value: boolean) {
    enabled.value = value;
    localStorage.setItem(storageKey, String(value));
    // The next preview has no overlay and sends no paths.
    if (!value) forgetPreview();
    emit('input', value);
}
</script>

<template>
    <div
        class="flex items-center gap-2 px-1.5"
        v-tooltip="
            __(
                'Click text or images in the preview to jump to their field. Hold Alt (⌥) to select the surrounding set.',
            )
        "
    >
        <Switch
            :id="id"
            size="sm"
            :aria-labelledby="`${id}-label`"
            :model-value="enabled"
            @update:model-value="update"
        />
        <Label :id="`${id}-label`" :for="id" :text="__('Inspect')" class="cursor-pointer whitespace-nowrap" />
    </div>
</template>
