/**
 * The CP half: answers the preview overlay, opens the clicked field in the publish form and
 * outlines in the preview whatever field the editor points at in the form.
 *
 * The overlay talks to the window that frames it. In the pop-out preview that is a separate
 * CP window without the form, so messages hop between windows over a BroadcastChannel.
 */
import { watch } from 'vue';
import FollowToggle from './FollowToggle.vue';
import { isFrameMessage } from './messages';
import { isNearer, relatedEntryLink, resolvePath } from './resolve';
import { forgetPreview, overlayWindows, preview } from './store';
import Toggle from './Toggle.vue';
import type { Body, FrameMessage, OverlayConfig, ParentMessage } from './types';

type ToFrame = Body<ParentMessage>;
/** Between the windows of one browser, which may edit several items at once: frame messages name their item. */
type Relay =
    | { to: 'editor'; message: FrameMessage }
    | { to: 'frame'; ref: string; message: ToFrame }
    | { to: 'closed'; ref: string };

const SOURCE = 'statamic-better-live-preview';
/** A publish field's root. Inputs have an inner `[data-ui-input-group]` without the field header. */
const FIELD = '[data-ui-input-group]:has(> [data-ui-field-header])';
// In order of preference, as in core's reveal: text controls before buttons.
const FOCUSABLE = [
    'input:not([type="hidden"]):not([disabled]):not(.sr-only)',
    'textarea:not([disabled]):not(.sr-only)',
    '[contenteditable="true"]',
    'select:not([disabled])',
    '[role="combobox"], [role="switch"]',
    'button:not([disabled])',
];

const containers = new Map<string, PublishContainer>();
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(SOURCE) : null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** The preview frame shown in this window and the paths its page renders. */
let frame: { window: Window; origin: string; ref: string; paths: string[] } | null = null;

Statamic.booting(() => {
    Statamic.$components.register('better-live-preview-toggle', Toggle);
    Statamic.$components.register('better-live-preview-follow-toggle', FollowToggle);
    registerFieldActions();
    Statamic.$events.$on('publish-container-created', (container) => containers.set(container.name, container));
    Statamic.$events.$on('publish-container-destroyed', ({ name }) => {
        containers.delete(name);
        // Leaving the item (Inertia navigation) takes its preview along.
        if (frame && !containerFor(frame.ref)) closePreview();
    });
});

addEventListener('message', (event: MessageEvent<unknown>) => {
    const iframe = previewFrame();
    if (!iframe || event.source !== iframe.contentWindow || !isFrameMessage(event.data)) return;
    // The frame may have navigated away from the preview target, e.g. through a link.
    if (event.origin === 'null' || event.origin !== new URL(iframe.src, location.href).origin) return;

    const source = event.source as Window;

    if (event.data.type === 'ready') {
        frame = { window: source, origin: event.origin, ref: event.data.ref, paths: event.data.paths };
        overlayWindows.add(source);
        toFrame({ type: 'init', inspect: preview.inspect });
        // With Inspect off the overlay stays idle; it asks again once switched on.
        if (event.data.needsConfig && preview.inspect) void sendConfig(iframe, source);
    }

    toEditor(event.data);
});

let configRequest = 0;

/**
 * A headless frontend gets its content from the API, not the overlay config with it: the CP
 * fetches the config with the preview's token and passes it on whenever the overlay asks.
 */
async function sendConfig(iframe: HTMLIFrameElement, source: Window): Promise<void> {
    // The token from the URL the CP set, not from the frame: the page may have navigated.
    const token = new URL(iframe.src, location.href).searchParams.get('token');
    if (!token) return;

    const request = ++configRequest;
    let config: OverlayConfig;
    try {
        const response = await fetch(
            `${Statamic.$config.get('cpUrl')}/better-live-preview/config?${new URLSearchParams({ token })}`,
            { headers: { Accept: 'application/json' } },
        );
        if (!response.ok) return;
        // The overlay validates it.
        config = (await response.json()) as OverlayConfig;
    } catch {
        // Offline or not JSON: the overlay keeps its map and asks again with the next change.
        return;
    }

    // A later request or another frame took over while this one ran.
    if (request === configRequest && frame?.window === source) postToOwnFrame({ type: 'config', config }, frame.ref);
}

channel?.addEventListener('message', ({ data }: MessageEvent<Relay>) => {
    if (data.to === 'frame') postToOwnFrame(data.message, data.ref);
    if (data.to === 'editor') handle(data.message, false);
    // The pop-out window closed: its frame was registered as this window.
    if (data.to === 'closed' && frame?.window === window && frame.ref === data.ref) closePreview();
});

// A pop-out window has no form for its frame. Closing it (or popping back in) ends that preview.
addEventListener('pagehide', () => {
    if (frame && frame.window !== window && !containerFor(frame.ref)) {
        channel?.postMessage({ to: 'closed', ref: frame.ref } satisfies Relay);
    }
});

// A click into an iframe of the preview page (a video player) moves the focus from here into it
// without an event in the page; the overlay checks where the focus went. Not for Tab, which is no click.
let tabbing = false;
addEventListener('keydown', (event) => (tabbing = event.key === 'Tab'), { capture: true });
addEventListener('keyup', () => (tabbing = false), { capture: true });
addEventListener('blur', () => {
    const iframe = previewFrame();
    if (frame && preview.inspect && !tabbing && iframe && document.activeElement === iframe) {
        postToOwnFrame({ type: 'focus' }, frame.ref);
    }
    // Tab released elsewhere sends no keyup here.
    tabbing = false;
});

function previewFrame(): HTMLIFrameElement | null {
    return document.querySelector<HTMLIFrameElement>('#live-preview-iframe');
}

function previewWindow(): Window | null {
    return previewFrame()?.contentWindow ?? null;
}

function toEditor(message: FrameMessage): void {
    if (!handle(message, true)) channel?.postMessage({ to: 'editor', message } satisfies Relay);
}

function toFrame(message: ToFrame): void {
    if (frame && !postToOwnFrame(message, frame.ref)) {
        channel?.postMessage({ to: 'frame', ref: frame.ref, message } satisfies Relay);
    }
}

function postToOwnFrame(message: ToFrame, ref: string): boolean {
    if (!frame || frame.ref !== ref || frame.window !== previewWindow()) return false;

    frame.window.postMessage({ source: SOURCE, version: 1, ...message } satisfies ParentMessage, frame.origin);
    return true;
}

/** Handles a message when this window has the form for it. */
function handle(message: FrameMessage, local: boolean): boolean {
    const container = containerFor(message.ref);
    if (!container) return false;

    if (message.type === 'ready' && !local) {
        // The frame lives in the pop-out window; remember what it shows for reverse hovering.
        frame = { window: window, origin: '', ref: message.ref, paths: message.paths };
    }
    if (message.type === 'ready') {
        toFrame({ type: 'inspect', enabled: preview.inspect });
        if (preview.inspect) remember(container, message.paths);
        else forgetPreview();
    }
    if (message.type === 'select' && preview.inspect) void open(container, message.path);

    return true;
}

function containerFor(ref: string): PublishContainer | undefined {
    const all = [...containers.values()].reverse();
    const referenceOf = (container: PublishContainer) =>
        container.reference && typeof container.reference === 'object'
            ? container.reference.value
            : container.reference;

    return (
        all.find((container) => referenceOf(container) === ref) ??
        // Items that are being created have no id yet: `entry::`.
        (ref.endsWith('::') ? all.find((container) => !referenceOf(container)) : undefined)
    );
}

// --- Opening a field -----------------------------------------------------------------------

async function open(container: PublishContainer, path: string): Promise<void> {
    const resolved = resolvePath(container.values.value, path);
    const find = () =>
        resolved
            ? resolved.row
                ? rowElement(container, resolved.path)
                : fieldElement(container, resolved.path)
            : null;

    let element = find();
    if (!element) {
        Statamic.$toast.info(__('This field is not in the form.'));
        return;
    }

    // Activates the tab and expands replicator sets around the field.
    Statamic.$reveal.element(element);
    await expandCollapsedSets(element);
    // Sets expand with a 250 ms transition.
    await wait(reducedMotion.matches ? 50 : 280);

    element = find() ?? element;
    element.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' });

    const control = resolved?.row
        ? firstControl(element)
        : ((resolved?.item ? relatedEntryLink(element, resolved.item) : null) ?? ownControl(element));
    // Statamic's textarea has a `focus` prop that can shadow the native method.
    if (control) HTMLElement.prototype.focus.call(control, { preventScroll: true });

    flash(element);
}

/** The field's first control, skipping fields nested in it (a Bard field's sets, a group's fields). */
function ownControl(field: HTMLElement): HTMLElement | null {
    for (const selector of FOCUSABLE) {
        for (const control of field.querySelectorAll<HTMLElement>(selector)) {
            if (control.closest(FIELD) !== field || control.closest('[data-ui-field-header]')) continue;
            if (control.checkVisibility()) return control;
        }
    }

    return null;
}

function firstControl(root: HTMLElement): HTMLElement | null {
    for (const selector of FOCUSABLE) {
        for (const control of root.querySelectorAll<HTMLElement>(selector)) {
            if (!control.closest('[data-ui-field-header]') && control.checkVisibility()) return control;
        }
    }

    return null;
}

interface Anchor {
    /** The field id: the element's own, or the one a label is for. */
    id: string;
    label: boolean;
    element: Element;
}

/** Field ids and the labels for them, in document order: one DOM pass for many lookups. */
function fieldAnchors(): Anchor[] {
    const anchors: Anchor[] = [];
    for (const element of document.querySelectorAll('[id^="field_"], label[for^="field_"]')) {
        if (element instanceof HTMLLabelElement && element.htmlFor.startsWith('field_')) {
            anchors.push({ id: element.htmlFor, label: true, element });
        }
        if (element.id.startsWith('field_')) anchors.push({ id: element.id, label: false, element });
    }

    return anchors;
}

/** The field's wrapper. Statamic 6.40+ prefixes ids with the container name. */
function fieldElement(container: PublishContainer, path: string, anchors = fieldAnchors()): HTMLElement | null {
    const suffix = path.replaceAll('.', '_');

    for (const id of [`field_${container.name}_${suffix}`, `field_${suffix}`]) {
        const anchor = (
            anchors.find((candidate) => candidate.id === id && candidate.label) ??
            anchors.find((candidate) => candidate.id === id)
        )?.element;
        const wrapper = anchor?.closest<HTMLElement>(FIELD) ?? anchor?.closest<HTMLElement>('[data-ui-input-group]');
        if (wrapper) return wrapper;
    }

    return null;
}

/** A set or grid row: found through any field inside it. */
function rowElement(container: PublishContainer, path: string, anchors = fieldAnchors()): HTMLElement | null {
    const suffix = path.replaceAll('.', '_');

    for (const prefix of [`field_${container.name}_${suffix}_`, `field_${suffix}_`]) {
        const inner = anchors.find((candidate) => candidate.id.startsWith(prefix))?.element;
        const row = inner?.closest<HTMLElement>('[data-type], [data-reorder-focus], tr');
        if (row) return row;
    }

    return null;
}

/** Bard sets don't take part in Statamic's reveal; open them through their header button. */
async function expandCollapsedSets(element: HTMLElement): Promise<void> {
    for (let attempt = 0; attempt < 5 && !element.checkVisibility(); attempt++) {
        const sets = ancestors(element).filter((ancestor) => ancestor.matches('[data-type]'));
        const collapsed = sets.reverse().find((set) => {
            const content = set.querySelector(':scope > header ~ div');
            return content instanceof HTMLElement && !content.checkVisibility();
        });
        if (!collapsed) return;

        collapsed.querySelector<HTMLElement>(':scope > header > button')?.click();
        await wait(50);
    }
}

/**
 * Rings the field for a moment like core's focus outline, with a gap around the field.
 * Constant keyframes: the ring appears and disappears without a transition.
 */
function flash(element: HTMLElement): void {
    const styles = getComputedStyle(element);
    const ring = {
        outline: `${styles.getPropertyValue('--focus-outline-width').trim() || '2px'} solid ${
            styles.getPropertyValue('--focus-outline-color').trim() || 'currentColor'
        }`,
        outlineOffset: '4px',
        borderRadius: styles.getPropertyValue('--radius-lg').trim() || '0.5rem',
    };

    element.animate([ring, ring], { duration: 1500 });
}

// --- Reverse hover -------------------------------------------------------------------------

let highlightTimer = 0;
let highlighted: string | null = null;
/** A field shown on purpose stays outlined until the pointer reaches another field. */
let shown = false;

/**
 * Pointing at a field outlines it in the preview. With "Follow focus" on, focusing one
 * (typing, tabbing, opening a set) also scrolls the preview to it. Both listen passively.
 */
function highlight(target: EventTarget | null, reveal: boolean, delay: number): void {
    if (!frame || !preview.inspect || !(target instanceof Element)) return;
    // Live Preview closed: the frame is gone (a pop-out frame registers as this window).
    if (frame.window !== window && frame.window !== previewWindow()) return closePreview();

    clearTimeout(highlightTimer);
    highlightTimer = window.setTimeout(() => {
        const path = frame ? pathAt(target, frame.ref, frame.paths) : null;
        if (!reveal && (path === highlighted || (path === null && shown))) return;

        highlighted = path;
        shown = reveal;
        toFrame({ type: 'highlight', path, reveal });
    }, delay);
}

watch(
    () => preview.inspect,
    (enabled) => {
        clearTimeout(highlightTimer);
        if (frame && frame.window !== window && frame.window !== previewWindow()) closePreview();
        if (!enabled) {
            highlighted = null;
            shown = false;
            forgetPreview();
        } else if (frame) {
            const container = containerFor(frame.ref);
            if (container) remember(container, frame.paths);
        }
        toFrame({ type: 'inspect', enabled });
    },
);

document.addEventListener('pointerover', (event) => highlight(event.target, false, 120), { passive: true });
document.addEventListener('focusin', (event) => preview.follow && highlight(event.target, true, 150), {
    passive: true,
});

// --- Show in preview -----------------------------------------------------------------------

/** Field types whose values the preview can show; others map to their set at best. */
const MAPPED_FIELDTYPES = [
    'text',
    'textarea',
    'markdown',
    'bard',
    'assets',
    'entries',
    'terms',
    'users',
    'link',
    'replicator',
    'grid',
    'group',
    'list',
    'table',
    'video',
];

/** What the current preview renders, as publish form paths and row ids. */
function remember(container: PublishContainer, paths: string[]): void {
    forgetPreview();
    for (const path of paths) {
        const resolved = resolvePath(container.values.value, path);
        if (!resolved) continue;
        if (isNearer(path, preview.fields.get(resolved.path))) preview.fields.set(resolved.path, path);
        if (resolved.row) preview.rows.set(path.split('.').at(-1)!, path);
    }
}

// Closing Live Preview removes the frame without an event; hide the actions with it.
setInterval(() => {
    if (preview.fields.size && !previewFrame() && frame?.window !== window) closePreview();
}, 1000);

function closePreview(): void {
    frame = null;
    highlighted = null;
    shown = false;
    forgetPreview();
}

function reveal(path: string | undefined): void {
    if (!path) return;

    clearTimeout(highlightTimer);
    highlighted = path;
    shown = true;
    toFrame({ type: 'highlight', path, reveal: true });
}

/** Core's field actions: a quick button in the field header and an item in its menu. */
function registerFieldActions(): void {
    const title = __('Show in preview');
    const fieldPath = ({ fieldPathPrefix, handle }: { fieldPathPrefix?: string; handle: string }) =>
        preview.fields.get(fieldPathPrefix ? `${fieldPathPrefix}.${handle}` : handle);
    const field = {
        title,
        icon: 'eye',
        quick: true,
        visibleWhenReadOnly: true,
        visible: (payload: never) => Boolean(fieldPath(payload)),
        run: (payload: never) => reveal(fieldPath(payload)),
    };
    const rowPath = ({ values }: { values?: { _id?: string } }) =>
        values?._id ? preview.rows.get(values._id) : undefined;
    const set = {
        title,
        icon: 'eye',
        visibleWhenReadOnly: true,
        visible: (payload: never) => Boolean(rowPath(payload)),
        run: (payload: never) => reveal(rowPath(payload)),
    };

    for (const type of MAPPED_FIELDTYPES) Statamic.$fieldActions.add(`${type}-fieldtype`, field);
    Statamic.$fieldActions.add('replicator-fieldtype-set', set);
}

/** The innermost field or set under the pointer that the preview renders. */
function pathAt(target: Element, ref: string, paths: string[]): string | null {
    const container = containerFor(ref);
    if (!container || !target.closest('.live-preview, [data-ui-input-group]')) return null;

    const anchors = fieldAnchors();
    const elements = new Map<Element, string>();
    for (const path of paths) {
        const resolved = resolvePath(container.values.value, path);
        const element =
            resolved &&
            (resolved.row
                ? rowElement(container, resolved.path, anchors)
                : fieldElement(container, resolved.path, anchors));
        if (element && isNearer(path, elements.get(element))) elements.set(element, path);
    }

    for (const element of ancestors(target)) {
        const path = elements.get(element);
        if (path) return path;
    }

    return null;
}

function ancestors(element: Element): Element[] {
    const list: Element[] = [];
    for (let current: Element | null = element; current; current = current.parentElement) list.push(current);
    return list;
}

function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
