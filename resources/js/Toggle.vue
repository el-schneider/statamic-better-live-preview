<script setup lang="ts">
import { Label, Switch } from '@statamic/cms/ui';
import { onMounted, useId, watch } from 'vue';
import { overlayWindows, preview } from './store';

// A Live Preview toolbar input: its value travels with every preview request as the
// `better_live_preview` extra, so switching it off also skips the work on the server.
const props = defineProps<{ value?: boolean; loading?: boolean }>();
const emit = defineEmits<{ input: [value: boolean] }>();

const id = useId();

onMounted(() => {
    if (props.value !== undefined) preview.inspect = props.value;
    // Unset means on; only an editor's earlier "off" needs to reach the server.
    else if (!preview.inspect) emit('input', false);
});

/**
 * Targets with `refresh: false` hot-reload: they swap the page's body, and the overlay script
 * in the new body never runs. If the frame has no overlay running yet, reload it once the
 * preview request finishes.
 */
let reload: { frame: HTMLIFrameElement | null; seenLoading: boolean } | null = null;

function currentFrame(): HTMLIFrameElement | null {
    const frame = document.getElementById('live-preview-iframe');
    return frame instanceof HTMLIFrameElement ? frame : null;
}

/** True when an overlay runs in the iframe: it reported `ready`, or its host is in the document. */
function hasOverlay(iframe: HTMLIFrameElement): boolean {
    // Cross-origin frames (headless frontends) hide their document.
    if (iframe.contentWindow && overlayWindows.has(iframe.contentWindow)) return true;
    try {
        return !!iframe.contentDocument?.querySelector('better-live-preview');
    } catch {
        return false;
    }
}

watch(
    () => props.loading,
    (loading) => {
        if (!reload) return;
        if (loading) {
            reload.seenLoading = true;
            return;
        }

        const current = currentFrame();
        if (!current) return;

        if (!reload.frame) {
            // The iframe appeared while a request was in flight; wait in case our toggle starts another.
            reload.frame = current;
            if (reload.seenLoading) reload = null;
            return;
        }

        const done = reload.seenLoading;
        if (current !== reload.frame || hasOverlay(current)) {
            if (done) reload = null;
            return;
        }

        if (done) reload = null;
        current.setAttribute('src', current.src);
    },
);

function update(value: boolean) {
    preview.inspect = value;
    localStorage.setItem('statamic.better-live-preview.enabled', String(value));
    const frame = currentFrame();
    reload = value && (!frame || !hasOverlay(frame)) ? { frame, seenLoading: false } : null;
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
            :model-value="preview.inspect"
            @update:model-value="update"
        />
        <Label :id="`${id}-label`" :for="id" :text="__('Inspect')" class="cursor-pointer whitespace-nowrap" />
    </div>
</template>
