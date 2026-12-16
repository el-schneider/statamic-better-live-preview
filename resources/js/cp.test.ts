// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { preview } from './store';
import type { ParentMessage } from './types';

// The CP provides Vue as a global; the Statamic Vite plugin resolves `vue` to it.
await vi.hoisted(async () => {
    vi.stubGlobal('Vue', await import('@vue/runtime-dom'));
});
vi.mock('./Toggle.vue', () => ({ default: {} }));
vi.mock('./FollowToggle.vue', () => ({ default: {} }));

const envelope = { source: 'statamic-better-live-preview', version: 1 } as const;
let iframe: HTMLIFrameElement;
let posted: ParentMessage[];
const fieldActions: string[] = [];
let boot = () => {};

beforeAll(async () => {
    vi.stubGlobal('__', (key: string) => key);
    vi.stubGlobal('Statamic', {
        booting: (callback: () => void) => (boot = callback),
        $components: { register: () => {} },
        $events: { $on: () => {} },
        $fieldActions: { add: (binding: string) => fieldActions.push(binding) },
    });
    await import('./cp');
    boot();
});

beforeEach(() => {
    posted = [];
    preview.inspect = true;
    // srcdoc keeps happy-dom from loading the page.
    document.body.innerHTML = '<iframe id="live-preview-iframe" srcdoc="" src="https://site.test/page"></iframe>';
    iframe = document.querySelector('iframe')!;
    vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation((message: unknown) => {
        posted.push(message as ParentMessage);
    });
    window.dispatchEvent(
        new MessageEvent('message', {
            data: { ...envelope, type: 'ready', ref: 'entry::1', paths: [] },
            origin: 'https://site.test',
            source: iframe.contentWindow,
        }),
    );
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(iframe);
});

it('offers Show in preview on the fieldtypes the preview maps', () => {
    expect(fieldActions).toEqual(expect.arrayContaining(['list-fieldtype', 'table-fieldtype', 'video-fieldtype']));
});

describe('losing the focus to the preview', () => {
    const focusSent = () => posted.some((message) => message.type === 'focus');

    it('tells the preview, which checks for a click into one of its iframes', () => {
        window.dispatchEvent(new FocusEvent('blur'));

        expect(focusSent()).toBe(true);
    });

    it('tells nothing for Tab, with Inspect off or when the focus went elsewhere', () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        window.dispatchEvent(new FocusEvent('blur'));

        preview.inspect = false;
        window.dispatchEvent(new FocusEvent('blur'));

        preview.inspect = true;
        vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
        window.dispatchEvent(new FocusEvent('blur'));

        expect(focusSent()).toBe(false);
    });

    it('tells only its own frame, never a pop-out window', () => {
        const relay = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
        // Statamic replaced the frame; the old one is still registered.
        const replaced = iframe.cloneNode() as HTMLIFrameElement;
        iframe.replaceWith(replaced);
        vi.spyOn(document, 'activeElement', 'get').mockReturnValue(replaced);

        window.dispatchEvent(new FocusEvent('blur'));

        expect(focusSent()).toBe(false);
        expect(relay.mock.calls.flat()).not.toContainEqual(expect.objectContaining({ message: { type: 'focus' } }));
    });
});
