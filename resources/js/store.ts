import { reactive } from 'vue';

/** CP state shared by the toolbar buttons, the field actions and the messaging in cp.ts. */
export const preview = reactive({
    /** Publish form paths (`page_builder.0.title`) → preview paths, for what the preview renders. */
    fields: new Map<string, string>(),
    /** Row ids of rendered sets and grid rows → preview paths. */
    rows: new Map<string, string>(),
    /** The Inspect switch: whether previews get the overlay. */
    inspect: localStorage.getItem('statamic.better-live-preview.enabled') !== 'false',
    /** Whether focusing a field scrolls the preview to it. */
    follow: localStorage.getItem('statamic.better-live-preview.follow') === 'true',
});

/** Preview windows whose overlay reported `ready`: switching Inspect on needs no reload for them. */
export const overlayWindows = new WeakSet<Window>();

export function forgetPreview(): void {
    preview.fields.clear();
    preview.rows.clear();
}
