/**
 * Click-to-edit in Statamic's Live Preview for headless frontends: starts the Better Live
 * Preview overlay when the page runs in the Live Preview frame. Safe to import on the server;
 * nothing runs before enableLivePreview().
 */
import { decode } from '../../../resources/js/stega';

/** What Statamic posts to the frame when the editor changes the content of a `refresh: false` target. */
export interface RefreshEvent {
    /** The preview URL of the updated content. */
    url: string;
    /** The Live Preview token: pass it to the API, as `?token=` or the `X-Statamic-Token` header. */
    token: string;
    /** The previewed item, `entry::<id>`. */
    reference?: string;
}

export interface LivePreviewOptions {
    /**
     * The Control Panel's origin or any URL on it, e.g. `https://cms.example.com/cp`. The page
     * talks to no other page that frames it: the script runs for every visitor. Required; an
     * unset environment variable (undefined) makes enableLivePreview() warn and do nothing.
     */
    cpOrigin: string | undefined;
    /** Refetches the content after an edit, for targets with `refresh: false`. Reloads the page when omitted. */
    onRefresh?: (event: RefreshEvent) => void | Promise<void>;
}

let warned = false;

/** Starts the overlay inside the Live Preview frame and does nothing elsewhere. Returns a function that stops it. */
export function enableLivePreview(options: LivePreviewOptions): () => void {
    if (typeof window === 'undefined' || window.parent === window) return () => {};

    const cpOrigin = originOf(options?.cpOrigin);
    if (!cpOrigin) {
        // An unset environment variable must not break the page.
        if (!warned) console.warn('enableLivePreview() needs the Control Panel URL as `cpOrigin`.');
        warned = true;
        return () => {};
    }

    const listeners = new AbortController();
    let stopOverlay: (() => void) | undefined;

    addEventListener(
        'message',
        (event: MessageEvent<unknown>) => {
            if (event.source !== window.parent || event.origin !== cpOrigin) return;
            const refresh = toRefreshEvent(event.data);
            if (!refresh) return;

            if (options.onRefresh) void options.onRefresh(refresh);
            else location.reload();
        },
        { signal: listeners.signal },
    );

    // Loaded on demand: visitors outside Live Preview never download the overlay.
    void import('../../../resources/js/overlay').then(({ start }) => {
        if (!listeners.signal.aborted) stopOverlay = start(null, cpOrigin);
    });

    return () => {
        listeners.abort();
        stopOverlay?.();
    };
}

/**
 * Removes the invisible field markers from a string, or from every string in an array or a
 * plain object. Use it on values you compare, use as keys or put into URLs.
 */
export function stegaClean<T>(value: T): T {
    if (typeof value === 'string') return (decode(value)?.text ?? value) as T;
    if (Array.isArray(value)) return value.map(stegaClean) as T;
    if (isPlainObject(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, stegaClean(item)])) as T;
    }

    return value;
}

/** The origin of a URL; null for anything else, including opaque origins like `null`. */
function originOf(url: unknown): string | null {
    try {
        const { origin } = new URL(url as string);
        return origin === 'null' ? null : origin;
    } catch {
        return null;
    }
}

function toRefreshEvent(data: unknown): RefreshEvent | null {
    if (!isPlainObject(data) || data.name !== 'statamic.preview.updated') return null;
    if (typeof data.url !== 'string' || typeof data.token !== 'string') return null;

    return {
        url: data.url,
        token: data.token,
        ...(typeof data.reference === 'string' && { reference: data.reference }),
    };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null) return false;
    const prototype: unknown = Object.getPrototypeOf(value);

    return prototype === Object.prototype || prototype === null;
}
