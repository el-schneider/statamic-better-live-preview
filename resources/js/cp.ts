/**
 * The CP half: answers the preview overlay, opens the clicked field in the publish form and
 * outlines in the preview whatever field the editor points at in the form.
 *
 * The overlay talks to the window that frames it. In the pop-out preview that is a separate
 * CP window without the form, so messages hop between windows over a BroadcastChannel.
 */
import { resolvePath } from './resolve';
import Toggle from './Toggle.vue';
import type { Body, FrameMessage, ParentMessage } from './types';

type ToFrame = Body<ParentMessage>;
type Relay = { to: 'editor'; message: FrameMessage } | { to: 'frame'; message: ToFrame };

const SOURCE = 'statamic-better-live-preview';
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
    Statamic.$events.$on('publish-container-created', (container) => containers.set(container.name, container));
    Statamic.$events.$on('publish-container-destroyed', ({ name }) => containers.delete(name));
});

addEventListener('message', (event: MessageEvent<FrameMessage>) => {
    const iframe = previewFrame();
    if (event.data?.source !== SOURCE || event.data.version !== 1 || !iframe || event.source !== iframe.contentWindow)
        return;
    // The frame may have navigated away from the preview target, e.g. through a link.
    if (event.origin !== new URL(iframe.src, location.href).origin) return;

    const source = event.source as Window;

    if (event.data.type === 'ready') {
        frame = { window: source, origin: event.origin, ref: event.data.ref, paths: event.data.paths };
        toFrame({ type: 'init' });
    }

    toEditor(event.data);
});

channel?.addEventListener('message', ({ data }: MessageEvent<Relay>) => {
    if (data.to === 'frame') postToOwnFrame(data.message);
    if (data.to === 'editor') handle(data.message, false);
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
    if (!postToOwnFrame(message)) channel?.postMessage({ to: 'frame', message } satisfies Relay);
}

function postToOwnFrame(message: ToFrame): boolean {
    if (!frame || frame.window !== previewWindow()) return false;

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
    if (message.type === 'select') void open(container, message.path);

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

    const control = resolved?.row ? firstControl(element) : ownControl(element);
    // Statamic's textarea has a `focus` prop that can shadow the native method.
    if (control) HTMLElement.prototype.focus.call(control, { preventScroll: true });

    flash(element);
}

/** The field's first control, skipping fields nested in it (a Bard field's sets, a group's fields). */
function ownControl(field: HTMLElement): HTMLElement | null {
    for (const selector of FOCUSABLE) {
        for (const control of field.querySelectorAll<HTMLElement>(selector)) {
            if (control.closest('[data-ui-input-group]') !== field || control.closest('[data-ui-field-header]'))
                continue;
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

/** The field's wrapper. Statamic 6.40+ prefixes ids with the container name. */
function fieldElement(container: PublishContainer, path: string): HTMLElement | null {
    const suffix = path.replaceAll('.', '_');

    for (const id of [`field_${container.name}_${suffix}`, `field_${suffix}`]) {
        const anchor = document.getElementById(id) ?? document.querySelector(`label[for="${CSS.escape(id)}"]`);
        const wrapper = anchor?.closest<HTMLElement>('[data-ui-input-group]');
        if (wrapper) return wrapper;
    }

    return null;
}

/** A set or grid row: found through any field inside it. */
function rowElement(container: PublishContainer, path: string): HTMLElement | null {
    const suffix = path.replaceAll('.', '_');

    for (const prefix of [`field_${container.name}_${suffix}_`, `field_${suffix}_`]) {
        const inner = document.querySelector(`[id^="${CSS.escape(prefix)}"], label[for^="${CSS.escape(prefix)}"]`);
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

/** A short ring in the colour of the CP's focus outline, which follows the theme and dark mode. */
function flash(element: HTMLElement): void {
    const styles = getComputedStyle(element);
    const color =
        styles.getPropertyValue('--focus-outline-color').trim() ||
        styles.getPropertyValue('--theme-color-ui-accent-bg').trim() ||
        'currentColor';
    const ring = `0 0 0 3px ${color}`;
    const keyframes = reducedMotion.matches
        ? [{ boxShadow: ring }, { boxShadow: ring }]
        : [
              { boxShadow: `0 0 0 0 transparent` },
              { boxShadow: ring, offset: 0.15 },
              { boxShadow: ring, offset: 0.7 },
              { boxShadow: `0 0 0 3px transparent` },
          ];

    element.animate(keyframes, { duration: 1400, easing: 'ease-out' });
}

// --- Reverse hover -------------------------------------------------------------------------

let hoverTimer = 0;
let highlighted: string | null = null;

document.addEventListener('pointerover', (event) => {
    if (!frame || !(event.target instanceof Element)) return;
    // Live Preview closed: the frame is gone (a pop-out frame registers as this window).
    if (frame.window !== window && frame.window !== previewWindow()) {
        frame = null;
        return;
    }

    const target = event.target;
    clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => {
        const path = frame ? pathAt(target, frame.ref, frame.paths) : null;
        if (path === highlighted) return;

        highlighted = path;
        toFrame({ type: 'highlight', path, reveal: true });
    }, 120);
});

/** The innermost field or set under the pointer that the preview renders. */
function pathAt(target: Element, ref: string, paths: string[]): string | null {
    const container = containerFor(ref);
    if (!container || !target.closest('.live-preview, [data-ui-input-group]')) return null;

    const elements = new Map<Element, string>();
    for (const path of paths) {
        const resolved = resolvePath(container.values.value, path);
        const element =
            resolved && (resolved.row ? rowElement(container, resolved.path) : fieldElement(container, resolved.path));
        if (element && !elements.has(element)) elements.set(element, path);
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
