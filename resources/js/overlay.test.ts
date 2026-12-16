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

describe('related blocks', () => {
    const site = 'https://site.test';
    const card = (slug: string) =>
        `<li><a href="${site}/${slug}"><img src="${site}/img/${slug}.jpg" alt=""><h3>${slug}</h3></a><p class="excerpt-${slug}">Excerpt</p></li>`;
    const withFields = (fields: OverlayConfig['map']['fields'], sets: OverlayConfig['map']['sets'] = {}) => ({
        ...config,
        map: { ...config.map, fields: { ...config.map.fields, ...fields }, sets },
    });
    const related = { label: 'Related', type: 'entries', urls: [`${site}/a`, `${site}/b`, `${site}/c`] };
    const selected = (selector: string, init: MouseEventInit = {}) => {
        document
            .querySelector(selector)!
            .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
        return posted.at(-1);
    };
    const outlined = async (selector: string) => {
        document.querySelector(selector)!.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        await new Promise(requestAnimationFrame);
        return document.querySelector('[data-better-live-preview-hover]');
    };
    const begin = (map: OverlayConfig) => {
        stop = start(map);
        fromCp({ type: 'init', inspect: true });
    };

    it('selects the field from anywhere on a grid of linked cards', async () => {
        document.body.innerHTML = `<main><h1>Title${hidden('title')}</h1><section class="related"><h2>More</h2><ul>${card('a')}${card('b')}${card('c')}</ul></section></main>`;
        begin(withFields({ related }));

        expect(selected('.excerpt-b')).toMatchObject({ type: 'select', path: 'related' });
        expect(selected('img[src$="c.jpg"]')).toMatchObject({ type: 'select', path: 'related' });
        expect(selected('h2')).toMatchObject({ type: 'select', path: 'related' });
        expect(await outlined('.excerpt-a')).toBe(document.querySelector('section.related'));
    });

    it('finds the block around a single linked card', async () => {
        document.body.innerHTML = `<main><h1>Title${hidden('title')}</h1><section class="related"><h2>More</h2><ul>${card('a')}</ul></section></main>`;
        begin(withFields({ related: { ...related, urls: [`${site}/a`] } }));

        expect(selected('.excerpt-a')).toMatchObject({ type: 'select', path: 'related' });
        expect(await outlined('img')).toBe(document.querySelector('section.related'));
    });

    it('stops at the marked fields next to the block', async () => {
        document.body.innerHTML = `<main><section><h1>Title${hidden('title')}</h1><p class="intro">Intro${hidden('intro')}</p><p class="date">1 May</p><ul>${card('a')}${card('b')}</ul></section></main>`;
        begin(withFields({ related }));

        expect(selected('.excerpt-a')).toMatchObject({ type: 'select', path: 'related' });
        expect(selected('.intro')).toMatchObject({ type: 'select', path: 'intro' });
        posted = [];
        expect(selected('.date')).toBeUndefined();
        expect(await outlined('.excerpt-b')).toBe(document.querySelector('ul'));
    });

    it('selects the set outside the field’s block and the field inside, the set with Alt', () => {
        document.body.innerHTML = `<main><section class="set"><h2>Journal${hidden('blocks.s1.heading')}</h2><p class="lead">Unmarked lead</p><ul>${card('a')}${card('b')}</ul></section></main>`;
        begin(
            withFields(
                {
                    blocks: { label: 'Blocks', type: 'replicator' },
                    'blocks.s1.heading': { label: 'Heading', type: 'text', set: 'blocks.s1' },
                    'blocks.s1.articles': { ...related, label: 'Articles', set: 'blocks.s1' },
                },
                { 'blocks.s1': { label: 'Article cards', type: 'article_cards', parent: 'blocks' } },
            ),
        );

        expect(selected('.lead')).toMatchObject({ type: 'select', path: 'blocks.s1' });
        expect(selected('.excerpt-a')).toMatchObject({ type: 'select', path: 'blocks.s1.articles' });
        expect(selected('.excerpt-a', { altKey: true })).toMatchObject({ type: 'select', path: 'blocks.s1' });
    });

    it('outlines a duplicate in the navigation itself, never the block in the content', async () => {
        // The cards' own headers are no site chrome.
        const article = (slug: string) =>
            `<article><header><a href="${site}/${slug}">${slug}</a></header><p class="excerpt-${slug}">Excerpt</p></article>`;
        document.body.innerHTML = `<header><nav><a class="nav-a" href="${site}/a">A</a><a class="about" href="${site}/about">About</a></nav></header><main><h1>Title${hidden('title')}</h1><section class="related">${article('a')}${article('b')}</section></main><footer><a class="footer-b" href="${site}/b">B</a></footer>`;
        begin(withFields({ related }));

        expect(await outlined('.excerpt-a')).toBe(document.querySelector('section.related'));
        expect(await outlined('.nav-a')).toBe(document.querySelector('.nav-a'));
        expect(await outlined('.footer-b')).toBe(document.querySelector('.footer-b'));
        posted = [];
        expect(selected('.about')).toBeUndefined();
    });
});
