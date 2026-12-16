// @vitest-environment happy-dom
import { vercelStegaEncode } from '@vercel/stega';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { start } from './overlay';
import type { FrameMessage, OverlayConfig } from './types';

const CP = 'https://cp.test';
const envelope = { source: 'statamic-better-live-preview', version: 1 } as const;
const config: OverlayConfig = {
    map: {
        ref: 'entry::1',
        fields: { title: { label: 'Title', type: 'text' }, intro: { label: 'Intro', type: 'textarea' } },
        sets: {},
    },
    outline: { color: '#2563eb', labelColor: '#ffffff', haloColor: null, offset: 3 },
};
const hidden = (path: string) => vercelStegaEncode({ path });

/** Messages as the CP posts them; the test window is its own parent. */
function fromCp(data: object, origin = CP): void {
    window.dispatchEvent(new MessageEvent('message', { data: { ...envelope, ...data }, origin, source: window }));
}

let posted: FrameMessage[];
/** The targetOrigin of each posted message. */
let targets: unknown[];
let stop: () => void;

beforeEach(() => {
    posted = [];
    targets = [];
    vi.spyOn(window, 'postMessage').mockImplementation((message: unknown, target?: unknown) => {
        posted.push(message as FrameMessage);
        targets.push(target);
    });
    document.body.innerHTML = `<h1>Welcome${hidden('title')}</h1><img alt="Hero${hidden('title')}">`;
});

afterEach(() => {
    stop();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});

describe('headless overlay', () => {
    it('leaves the payloads in the DOM that the frontend rendered', () => {
        const before = document.body.innerHTML;
        stop = start(null, CP);

        fromCp({ type: 'init', inspect: true });
        fromCp({ type: 'config', config });

        expect(document.body.innerHTML).toBe(before);
    });

    it('asks for the config once, then reports the paths the page renders', () => {
        stop = start(null, CP);

        expect(posted).toEqual([{ ...envelope, type: 'ready', ref: '', paths: [], needsConfig: true }]);

        fromCp({ type: 'init', inspect: true });
        fromCp({ type: 'config', config });

        expect(posted).toEqual([
            { ...envelope, type: 'ready', ref: '', paths: [], needsConfig: true },
            { ...envelope, type: 'ready', ref: 'entry::1', paths: ['title'], needsConfig: false },
        ]);
        expect(targets).toEqual([CP, CP]);
    });

    it('takes no config from origins other than the CP', () => {
        stop = start(null, CP);

        fromCp({ type: 'init', inspect: true }, 'https://evil.test');
        fromCp({ type: 'config', config }, 'https://evil.test');

        expect(posted).toHaveLength(1);
        expect(document.querySelector('better-live-preview')).toBeNull();
    });

    it('asks again when the page renders paths the map lacks', async () => {
        stop = start(null, CP);
        fromCp({ type: 'init', inspect: true });
        fromCp({ type: 'config', config: { ...config, map: { ...config.map, fields: {} } } });
        expect(posted.at(-1)).toMatchObject({ type: 'ready', needsConfig: true });
        const count = posted.length;

        // The same config again (the answer to that `ready`) changes nothing.
        fromCp({ type: 'config', config: { ...config, map: { ...config.map, fields: {} } } });
        expect(posted).toHaveLength(count);

        document.body.append(Object.assign(document.createElement('p'), { textContent: `Intro${hidden('intro')}` }));
        await vi.waitFor(() => expect(posted).toHaveLength(count + 1));
        expect(posted.at(-1)).toMatchObject({ type: 'ready', needsConfig: true });
    });

    it('asks again after Statamic updated the content, which may bring assets and links', () => {
        const updated = { name: 'statamic.preview.updated', url: 'https://site.test/', token: 'abc' };
        stop = start(null, CP);
        fromCp({ type: 'init', inspect: true });
        fromCp({ type: 'config', config });
        const count = posted.length;

        window.dispatchEvent(
            new MessageEvent('message', { data: updated, origin: 'https://evil.test', source: window }),
        );
        expect(posted).toHaveLength(count);

        window.dispatchEvent(new MessageEvent('message', { data: updated, origin: CP, source: window }));
        expect(posted.at(-1)).toMatchObject({ type: 'ready', needsConfig: true });

        // Every edit asks, even while the last answer is on its way.
        window.dispatchEvent(new MessageEvent('message', { data: updated, origin: CP, source: window }));
        expect(posted).toHaveLength(count + 2);

        fromCp({ type: 'config', config });
        expect(posted).toHaveLength(count + 2);
    });

    it('stays idle with Inspect off until it is switched on', () => {
        stop = start(null, CP);
        fromCp({ type: 'init', inspect: false });

        expect(document.querySelector('better-live-preview')).toBeNull();
        expect(posted).toHaveLength(1);

        fromCp({ type: 'inspect', enabled: true });

        expect(document.querySelector('better-live-preview')).not.toBeNull();
        expect(posted).toHaveLength(2);
        expect(posted.at(-1)).toMatchObject({ type: 'ready', needsConfig: true });
    });

    it('copies text without payloads', () => {
        stop = start(null, CP);
        const selection = getSelection()!;
        selection.selectAllChildren(document.querySelector('h1')!);
        const event = new ClipboardEvent('copy', {
            clipboardData: new DataTransfer(),
            bubbles: true,
            cancelable: true,
        });

        document.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(event.clipboardData?.getData('text/plain')).toBe('Welcome');
        expect(event.clipboardData?.getData('text/html')).toBe('Welcome');
    });

    it('leaves the copy to a site’s own handler, and to plain text without getHTML()', () => {
        stop = start(null, CP);
        getSelection()!.selectAllChildren(document.querySelector('h1')!);
        const copy = () =>
            new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });

        const handled = copy();
        document.addEventListener('copy', (event) => event.preventDefault(), { once: true });
        document.dispatchEvent(handled);
        expect(handled.clipboardData?.getData('text/plain')).toBe('');

        // Safari before 18: shadow Element.prototype.getHTML for the copied <div>.
        const plain = copy();
        Object.defineProperty(HTMLElement.prototype, 'getHTML', { value: undefined, configurable: true });
        try {
            document.dispatchEvent(plain);
        } finally {
            delete (HTMLElement.prototype as Partial<HTMLElement>).getHTML;
        }
        expect(plain.clipboardData?.getData('text/plain')).toBe('Welcome');
        expect(plain.clipboardData?.getData('text/html')).toBe('');
        expect(typeof document.createElement('div').getHTML).toBe('function');
    });

    it('tells apart fields that share a text node by the caret, payloads included', () => {
        document.body.innerHTML = `<p>Hello${hidden('title')} World${hidden('intro')}</p>`;
        stop = start(null, CP);
        fromCp({ type: 'init', inspect: true });
        fromCp({ type: 'config', config });
        const text = document.querySelector('p')!.firstChild as Text;
        const clickAt = (offset: number) => {
            document.caretPositionFromPoint = () => ({ offsetNode: text, offset }) as unknown as CaretPosition;
            text.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return posted.at(-1);
        };

        expect(clickAt(2)).toMatchObject({ type: 'select', path: 'title' });
        // Right after the first payload, before the space.
        expect(clickAt(5 + hidden('title').length)).toMatchObject({ type: 'select', path: 'title' });
        expect(clickAt(text.data.length)).toMatchObject({ type: 'select', path: 'intro' });
    });
});

describe('unmarked images and links in a set', () => {
    const sets: OverlayConfig = {
        ...config,
        map: {
            ref: 'entry::1',
            fields: {
                blocks: { label: 'Blocks', type: 'replicator' },
                'blocks.a.title': { label: 'Title', type: 'text', set: 'blocks.a' },
                'blocks.a.text': { label: 'Text', type: 'textarea', set: 'blocks.a' },
                'blocks.a.image': {
                    label: 'Image',
                    type: 'assets',
                    set: 'blocks.a',
                    urls: ['/assets/a.jpg'],
                    assets: ['assets::a.jpg'],
                },
                'blocks.a.link': { label: 'Link', type: 'entries', set: 'blocks.a', urls: ['/about'] },
            },
            sets: { 'blocks.a': { label: 'Card', type: 'card', parent: 'blocks' } },
        },
    };
    const clickOn = (selector: string) => {
        posted = [];
        document.querySelector(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return posted.at(-1);
    };

    it('select the set when their URL matches no field', () => {
        document.body.innerHTML = `<div><h2>Card${hidden('blocks.a.title')}</h2><p>Text${hidden('blocks.a.text')}</p><img src="/assets/other.jpg"><img id="own" src="/assets/a.jpg"><a href="/elsewhere">More</a><a id="about" href="/about">About</a></div>`;
        stop = start(sets);
        fromCp({ type: 'init', inspect: true });

        expect(clickOn('img')).toMatchObject({ type: 'select', path: 'blocks.a' });
        expect(clickOn('a')).toMatchObject({ type: 'select', path: 'blocks.a' });
        expect(clickOn('#own')).toMatchObject({ type: 'select', path: 'blocks.a.image' });
        expect(clickOn('#about')).toMatchObject({ type: 'select', path: 'blocks.a.link' });
    });

    it('take the region of a set whose marks sit in its section’s header, which is no landmark', () => {
        document.body.innerHTML = `<header><p>Site</p></header><section><header><h2>Card${hidden('blocks.a.title')}</h2><p>Text${hidden('blocks.a.text')}</p></header><ul><li id="member">Member</li></ul></section>`;
        stop = start(sets);
        fromCp({ type: 'init', inspect: true });

        expect(clickOn('#member')).toMatchObject({ type: 'select', path: 'blocks.a' });
        expect(clickOn('body > header p')).toBeUndefined();
    });
});

describe('field attribute', () => {
    const field = (type: string, set?: string) => ({ label: type, type, ...(set && { set }) });
    const attributes: OverlayConfig = {
        ...config,
        map: {
            ref: 'entry::1',
            fields: {
                title: field('text'),
                video: field('video'),
                blocks: field('replicator'),
                'blocks.a.heading': field('text', 'blocks.a'),
                'blocks.a.quotes': field('entries', 'blocks.a'),
                'blocks.a.items': field('replicator', 'blocks.a'),
                'blocks.a.items.b.caption': field('text', 'blocks.a.items.b'),
                'blocks.a.items.b.toggle': field('toggle', 'blocks.a.items.b'),
            },
            sets: {
                'blocks.a': { label: 'Quotes', type: 'quotes', parent: 'blocks' },
                'blocks.a.items.b': { label: 'Item', type: 'item', parent: 'blocks.a.items', set: 'blocks.a' },
            },
        },
    };
    const attribute = (id: string, value: string, content = '') =>
        `<div id="${id}" data-better-live-preview-field="${value}">${content}</div>`;
    const clickOn = (selector: string, altKey = false) => {
        posted = [];
        document
            .querySelector(selector)!
            .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey }));
        return (posted.at(-1) as { path?: string } | undefined)?.path;
    };

    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        document.body.innerHTML = [
            `<h1>Title${hidden('title')}</h1>`,
            attribute('video', 'video', '<span>Player</span>'),
            '<section>',
            `<h2>Heading${hidden('blocks.a.heading')}</h2>`,
            attribute('quotes', 'quotes', `<p id="inner">Quote${hidden('blocks.a.heading')}</p>`),
            attribute('full', 'blocks.a.quotes'),
            attribute('typo', 'qoutes'),
            `<div id="b"><p>Caption${hidden('blocks.a.items.b.caption')}</p>${attribute('toggle', 'toggle')}${attribute('set', 'blocks.a.items.b')}</div>`,
            '</section>',
        ].join('');
        stop = start(attributes);
        fromCp({ type: 'init', inspect: true });
    });

    it('resolves a handle inside the innermost set around the element', () => {
        expect(clickOn('#quotes')).toBe('blocks.a.quotes');
        expect(clickOn('#toggle')).toBe('blocks.a.items.b.toggle');
    });

    it('falls back to top-level handles and takes full field and set paths as they are', () => {
        expect(clickOn('#video')).toBe('video');
        expect(clickOn('#full')).toBe('blocks.a.quotes');
        expect(clickOn('#set')).toBe('blocks.a.items.b');

        // A set without that handle; the top-level field inside it takes the set's region away.
        document.querySelector('#b')!.insertAdjacentHTML('beforeend', attribute('title-in-set', 'title'));
        stop();
        stop = start(attributes);
        fromCp({ type: 'init', inspect: true });
        expect(clickOn('#title-in-set')).toBe('title');
    });

    it('lets inner markers win, and Alt select the set around', () => {
        expect(clickOn('#inner')).toBe('blocks.a.heading');
        expect(clickOn('#quotes', true)).toBe('blocks.a');
        expect(clickOn('#toggle', true)).toBe('blocks.a.items.b');
    });

    it('ignores unknown values and warns about each once', async () => {
        document.querySelector('section')!.append(Object.assign(document.createElement('div'), { id: 'again' }));
        document.querySelector('#again')!.setAttribute('data-better-live-preview-field', 'qoutes');
        await new Promise((resolve) => setTimeout(resolve, 150));

        expect(clickOn('#typo')).toBe('blocks.a');
        expect(clickOn('#again')).toBe('blocks.a');
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('"qoutes"');
    });

    it('reports the paths, and outlines the element when the CP highlights its field', () => {
        expect(posted.at(-1)).toMatchObject({
            type: 'ready',
            paths: expect.arrayContaining(['video', 'blocks.a.quotes', 'blocks.a.items.b.toggle']),
        });

        const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {});
        fromCp({ type: 'highlight', path: 'blocks.a.items.b.toggle', reveal: true });

        expect(scrolled.mock.contexts).toEqual([document.querySelector('#toggle')]);
    });
});

describe('stop', () => {
    it('removes the overlay and stops listening', async () => {
        const sheets = document.adoptedStyleSheets.length;
        stop = start(null, CP);
        fromCp({ type: 'init', inspect: true });
        expect(document.querySelector('better-live-preview')).not.toBeNull();

        stop();
        fromCp({ type: 'config', config });
        document.body.append(Object.assign(document.createElement('p'), { textContent: `Intro${hidden('intro')}` }));
        await new Promise((resolve) => setTimeout(resolve, 150));

        expect(document.querySelector('better-live-preview')).toBeNull();
        expect(document.adoptedStyleSheets).toHaveLength(sheets);
        expect(posted).toHaveLength(1);
    });
});

describe('inline overlay', () => {
    it('strips the payloads that InjectOverlay’s page holds', () => {
        stop = start(config);

        expect(document.querySelector('h1')?.textContent).toBe('Welcome');
        expect(document.querySelector('img')?.getAttribute('alt')).toBe('Hero');
        expect(posted).toEqual([{ ...envelope, type: 'ready', ref: 'entry::1', paths: ['title'], needsConfig: false }]);
        // InjectOverlay serves the page to Live Preview requests only; the CP's origin is unknown before `init`.
        expect(targets).toEqual(['*']);
    });
});
