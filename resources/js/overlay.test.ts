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

    describe('a click into a video player, which the page never sees', () => {
        const video = { label: 'Video', type: 'video', videos: ['youtube:aqz-KE-bpKQ'] };
        const player = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ';
        const focus = (src: string) => {
            // srcdoc keeps happy-dom from loading the player.
            document.body.innerHTML = `<p>Intro</p><iframe srcdoc="" src="${src}"></iframe>`;
            stop = start({ ...config, map: { ...config.map, fields: { video } } });
            vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.querySelector('iframe'));
        };
        const selects = () => posted.filter((message) => message.type === 'select');

        it('selects the video’s field when the page loses focus to it, or the CP does', () => {
            focus(player);
            fromCp({ type: 'init', inspect: true });

            window.dispatchEvent(new FocusEvent('blur'));
            expect(posted.at(-1)).toMatchObject({ type: 'select', path: 'video' });

            posted = [];
            fromCp({ type: 'focus' });
            expect(posted).toMatchObject([{ type: 'select', path: 'video' }]);
        });

        it('keeps the video outlined after the next frame, not the element the pointer crossed', async () => {
            focus(player);
            fromCp({ type: 'init', inspect: true });
            const iframe = document.querySelector('iframe')!;
            document.querySelector('p')!.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));

            window.dispatchEvent(new FocusEvent('blur'));
            await new Promise((resolve) => requestAnimationFrame(resolve));
            await new Promise((resolve) => requestAnimationFrame(resolve));

            expect(iframe.hasAttribute('data-better-live-preview-hover')).toBe(true);
        });

        it('lets go of the iframe once selected, so a later focus change that does not enter it selects nothing', () => {
            focus(player);
            fromCp({ type: 'init', inspect: true });
            const blur = vi.spyOn(document.querySelector('iframe')!, 'blur');

            fromCp({ type: 'focus' });

            expect(blur).toHaveBeenCalledOnce();
        });

        it('selects nothing for iframes without a field, for Tab, with Inspect off, before init or from elsewhere', () => {
            focus('https://maps.example.com/embed/aqz-KE-bpKQ');
            fromCp({ type: 'init', inspect: true });
            fromCp({ type: 'focus' });
            stop();

            focus(player);
            fromCp({ type: 'focus' });
            fromCp({ type: 'init', inspect: true });
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
            window.dispatchEvent(new FocusEvent('blur'));
            fromCp({ type: 'focus' }, 'https://evil.test');
            window.dispatchEvent(
                new MessageEvent('message', { data: { ...envelope, type: 'focus' }, origin: CP, source: null }),
            );
            fromCp({ type: 'inspect', enabled: false });
            fromCp({ type: 'focus' });

            expect(selects()).toEqual([]);
        });
    });

    it('maps the whole card of a related entry, its image included, to the entry’s fields', () => {
        document.body.innerHTML = `<div>${member(0, 'Ines')}${member(1, 'Tomas')}</div>`;
        startTeam();

        expect(click(document.querySelectorAll('img')[1])).toMatchObject({
            type: 'select',
            path: 'members.1.portrait',
        });
        expect(click(document.querySelectorAll('figure')[0])).toMatchObject({ type: 'select', path: 'members.0' });
        expect(click(document.querySelectorAll('p')[1])).toMatchObject({ type: 'select', path: 'members.1.bio' });
    });

    it('gives the images of a figure card to the entry’s assets fields in order', () => {
        document.body.innerHTML = `<div>${member(0, 'Ines', '<img src="/img/logo.png">')}${member(1, 'Tomas')}</div>`;
        startTeam();

        expect(click(document.querySelectorAll('img')[1])).toMatchObject({ type: 'select', path: 'members.0.logo' });
    });

    it('places the card of a related entry that the navigation shows too', () => {
        document.body.innerHTML = `<nav><a href="#ines">Ines${hidden('members.0.title')}</a></nav><main>${member(0, 'Ines')}${member(1, 'Tomas')}</main>`;
        startTeam();

        expect(click(document.querySelectorAll('figure')[0])).toMatchObject({ type: 'select', path: 'members.0' });
        expect(click(document.querySelector('nav a')!)).toMatchObject({ type: 'select', path: 'members.0.title' });
        expect(document.querySelector('[data-better-live-preview-hover]')).toBe(document.querySelector('nav a'));
    });

    it('places the card of a related entry that a teaser in the page header shows too', () => {
        document.body.innerHTML = `<header><article><footer><a href="#ines">Ines${hidden('members.0.title')}</a></footer></article></header><main>${member(0, 'Ines')}${member(1, 'Tomas')}</main>`;
        startTeam();

        expect(click(document.querySelectorAll('figure')[0])).toMatchObject({ type: 'select', path: 'members.0' });
    });

    it('outlines a field where the pointer is when the navigation shows it too', () => {
        document.body.innerHTML = `<nav><a href="#">Welcome${hidden('title')}</a></nav><main><div><h1>Welcome${hidden('title')}</h1><p>Welcome${hidden('title')}</p></div></main>`;
        stop = start(config);
        fromCp({ type: 'init', inspect: true }, location.origin);

        click(document.querySelector('nav a')!);
        expect(document.querySelector('[data-better-live-preview-hover]')).toBe(document.querySelector('nav a'));
        // Both elements in the content share one outline.
        click(document.querySelector('h1')!);
        expect(document.querySelector('[data-better-live-preview-hover]')).toBe(document.querySelector('main > div'));
    });
});

/** A team member card as a related entry renders it: an unmarked portrait, a marked name and bio. */
function member(index: number, name: string, extra = ''): string {
    return `<figure><img src="/img/${name}.jpg">${extra}<h3>${name}${hidden(`members.${index}.title`)}</h3><p>Bio${hidden(`members.${index}.bio`)}</p></figure>`;
}

/** Starts the inline overlay with two related team members, each with a portrait and a logo field. */
function startTeam(): void {
    const fields = (index: number) => ({
        [`members.${index}.title`]: { label: 'Title', type: 'text', set: `members.${index}` },
        [`members.${index}.bio`]: { label: 'Bio', type: 'textarea', set: `members.${index}` },
        [`members.${index}.portrait`]: { label: 'Portrait', type: 'assets', set: `members.${index}` },
        [`members.${index}.logo`]: { label: 'Logo', type: 'assets', set: `members.${index}` },
    });
    stop = start({
        ...config,
        map: {
            ref: 'entry::1',
            fields: { members: { label: 'Team', type: 'entries' }, ...fields(0), ...fields(1) },
            sets: {
                'members.0': { label: 'Ines', type: '', parent: 'members' },
                'members.1': { label: 'Tomas', type: '', parent: 'members' },
            },
        },
    });
    fromCp({ type: 'init', inspect: true }, location.origin);
}

function click(element: Element): FrameMessage | undefined {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return posted.at(-1);
}
