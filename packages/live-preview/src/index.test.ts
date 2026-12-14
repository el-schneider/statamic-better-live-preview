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
    const cp = { postMessage: vi.fn() } as unknown as Window;
    const update = {
        name: 'statamic.preview.updated',
        url: 'https://site.test/?token=abc',
        token: 'abc',
        reference: 'entry::1',
    };
    const post = (data: unknown, source: unknown = cp, origin = 'https://cp.test') =>
        window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as Window }));

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('does nothing outside the Live Preview frame', () => {
        const onRefresh = vi.fn();
        const stop = enableLivePreview({ onRefresh });

        post(update, window);

        expect(onRefresh).not.toHaveBeenCalled();
        stop();
    });

    it('passes Statamic’s updates from the CP to onRefresh until stopped', () => {
        vi.spyOn(window, 'parent', 'get').mockReturnValue(cp);
        const onRefresh = vi.fn();
        const stop = enableLivePreview({ onRefresh, cpOrigin: 'https://cp.test' });

        post(update);
        post(update, window);
        post(update, cp, 'https://evil.test');
        post({ ...update, token: 1 });
        stop();
        post(update);

        expect(onRefresh).toHaveBeenCalledExactlyOnceWith({ url: update.url, token: 'abc', reference: 'entry::1' });
    });
});
