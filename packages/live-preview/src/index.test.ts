// @vitest-environment happy-dom
import { vercelStegaEncode } from '@vercel/stega';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { enableLivePreview, stegaClean } from './index';

const hidden = vercelStegaEncode({ path: 'title' });

describe('stegaClean', () => {
    it('removes payloads from strings, also in arrays and plain objects', () => {
        const data = {
            title: `Welcome${hidden}`,
            tags: [`News${hidden}`, 'Plain'],
            seo: { description: `Find us${hidden}` },
        };

        expect(stegaClean(data)).toEqual({
            title: 'Welcome',
            tags: ['News', 'Plain'],
            seo: { description: 'Find us' },
        });
        expect(data.title).toBe(`Welcome${hidden}`);
    });

    it('leaves other values alone', () => {
        const date = new Date();

        expect(stegaClean(date)).toBe(date);
        expect(stegaClean(42)).toBe(42);
        expect(stegaClean(null)).toBeNull();
        // A family emoji is joined with U+200D, one of the encoding's digits.
        expect(stegaClean('Family 👨‍👩‍👧')).toBe('Family 👨‍👩‍👧');
    });
});

describe('enableLivePreview', () => {
    const CP = 'https://cp.test';
    const cp = { postMessage: vi.fn() };
    const update = {
        name: 'statamic.preview.updated',
        url: 'https://site.test/?token=abc',
        token: 'abc',
        reference: 'entry::1',
    };
    const post = (data: unknown, source: unknown = cp, origin = CP) =>
        window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as Window }));
    /** Lets the dynamic import of the overlay resolve. */
    const overlayLoaded = async () => {
        await import('../../../resources/js/overlay');
        await new Promise((resolve) => setTimeout(resolve));
    };
    const inFrame = () => vi.spyOn(window, 'parent', 'get').mockReturnValue(cp as unknown as Window);

    afterEach(() => {
        vi.restoreAllMocks();
        cp.postMessage.mockClear();
        document.querySelector('better-live-preview')?.remove();
    });

    it('does nothing outside the Live Preview frame', () => {
        const onRefresh = vi.fn();
        const stop = enableLivePreview({ cpOrigin: CP, onRefresh });

        post(update, window);

        expect(onRefresh).not.toHaveBeenCalled();
        stop();
    });

    it('passes Statamic’s updates from the CP to onRefresh until stopped', () => {
        inFrame();
        const onRefresh = vi.fn();
        // Any URL of the CP names its origin.
        const stop = enableLivePreview({ onRefresh, cpOrigin: `${CP}/cp/collections` });

        post(update);
        post(update, window);
        post(update, cp, 'https://evil.test');
        post(update, cp, 'null');
        post({ ...update, token: 1 });
        stop();
        post(update);

        expect(onRefresh).toHaveBeenCalledExactlyOnceWith({ url: update.url, token: 'abc', reference: 'entry::1' });
    });

    it('reloads the page on updates without onRefresh', () => {
        inFrame();
        const reload = vi.spyOn(location, 'reload').mockImplementation(() => {});
        const stop = enableLivePreview({ cpOrigin: CP });

        post(update);

        expect(reload).toHaveBeenCalledOnce();
        stop();
    });

    it('asks only the CP for the overlay config', async () => {
        inFrame();
        const stop = enableLivePreview({ cpOrigin: CP });
        await overlayLoaded();

        expect(cp.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' }), CP);
        expect(cp.postMessage.mock.calls.every(([, origin]) => origin === CP)).toBe(true);
        stop();
    });

    it('starts no overlay when stopped before the overlay has loaded', async () => {
        inFrame();
        enableLivePreview({ cpOrigin: CP })();
        await overlayLoaded();

        expect(cp.postMessage).not.toHaveBeenCalled();
    });

    it('warns once and does nothing without a valid cpOrigin', async () => {
        inFrame();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const onRefresh = vi.fn();

        for (const cpOrigin of ['', 'cms.example.com', 'about:blank', undefined as unknown as string]) {
            enableLivePreview({ cpOrigin, onRefresh });
        }
        post(update);
        await overlayLoaded();

        expect(warn).toHaveBeenCalledOnce();
        expect(onRefresh).not.toHaveBeenCalled();
        expect(cp.postMessage).not.toHaveBeenCalled();
    });
});
