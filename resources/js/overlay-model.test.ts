import { describe, expect, it } from 'vite-plus/test';
import { breadcrumb, createUrlMatcher, isParentMessage, parseConfig, setFieldsOfKind } from './overlay-model';
import type { FieldMap } from './types';

const map: FieldMap = {
    ref: 'entry::1',
    fields: {
        page_builder: { label: 'Page builder', type: 'replicator' },
        'page_builder.a.cards': { label: 'Cards', type: 'replicator', set: 'page_builder.a' },
        'page_builder.a.cards.b.title': { label: 'Title', type: 'text', set: 'page_builder.a.cards.b' },
        'page_builder.a.cards.b.image': {
            label: 'Image',
            type: 'assets',
            set: 'page_builder.a.cards.b',
            assets: ['assets::images/team photo.jpg'],
            urls: ['/assets/images/team%20photo.jpg'],
        },
        'page_builder.a.cards.b.entry': {
            label: 'Page',
            type: 'entries',
            set: 'page_builder.a.cards.b',
            urls: ['/about'],
        },
    },
    sets: {
        'page_builder.a': { label: 'Teasers', type: 'teasers', parent: 'page_builder' },
        'page_builder.a.cards.b': {
            label: 'Card',
            type: 'card',
            parent: 'page_builder.a.cards',
            set: 'page_builder.a',
        },
    },
};

/** A related article as PreviewEncoder maps it: a set of its relation field, titled by the article. */
const related: FieldMap = {
    ref: 'entry::1',
    fields: {
        related: { label: 'Related articles', type: 'entries', urls: ['/journal/patience'] },
        'related.0.title': { label: 'Title', type: 'text', set: 'related.0' },
        'related.0.excerpt': { label: 'Excerpt', type: 'textarea', set: 'related.0' },
        'related.0.hero_image': { label: 'Hero image', type: 'assets', set: 'related.0', assets: ['images::a.jpg'] },
    },
    sets: { 'related.0': { label: 'What a timber pavilion taught us', type: '', parent: 'related' } },
};

describe('related items', () => {
    it('label the chip with the relation field, the item’s title and its field', () => {
        expect(breadcrumb(related, 'related.0.excerpt')).toEqual([
            'Related articles',
            'What a timber pavilion taught us',
            'Excerpt',
        ]);
    });

    it('give their card’s unmarked image to the item’s assets field', () => {
        expect(setFieldsOfKind(related, 'related.0', 'media')).toEqual(['related.0.hero_image']);
    });

    it('pass the config check', () => {
        const outline = { color: '#2563eb', labelColor: '#fff', haloColor: null, offset: 3 };

        expect(parseConfig(JSON.stringify({ map: related, outline }))).toEqual({ map: related, outline });
    });
});

describe('breadcrumb', () => {
    it('lists fields and sets from the outside in', () => {
        expect(breadcrumb(map, 'page_builder.a.cards.b.title')).toEqual([
            'Page builder',
            'Teasers',
            'Cards',
            'Card',
            'Title',
        ]);
        expect(breadcrumb(map, 'page_builder.a')).toEqual(['Page builder', 'Teasers']);
    });

    it('knows no inherited keys', () => {
        expect(breadcrumb(map, 'toString')).toEqual([]);
    });
});

describe('setFieldsOfKind', () => {
    it('finds a set’s media and link fields', () => {
        expect(setFieldsOfKind(map, 'page_builder.a.cards.b', 'media')).toEqual(['page_builder.a.cards.b.image']);
        expect(setFieldsOfKind(map, 'page_builder.a.cards.b', 'link')).toEqual(['page_builder.a.cards.b.entry']);
    });

    it('counts videos as media, not as links', () => {
        const video = { label: 'Video', type: 'video', set: 'a', urls: ['/film.mp4'] };
        const withVideo: FieldMap = { ref: 'entry::1', fields: { 'a.video': video }, sets: {} };

        expect(setFieldsOfKind(withVideo, 'a', 'media')).toEqual(['a.video']);
        expect(setFieldsOfKind(withVideo, 'a', 'link')).toEqual([]);
    });
});

describe('createUrlMatcher', () => {
    const match = createUrlMatcher(map, 'https://site.test/page');

    it('matches direct URLs, relative or absolute, with or without a trailing slash', () => {
        expect(match('/about/')).toEqual(['page_builder.a.cards.b.entry']);
        expect(match('https://site.test/about')).toEqual(['page_builder.a.cards.b.entry']);
        expect(match('/assets/images/team photo.jpg')).toEqual(['page_builder.a.cards.b.image']);
    });

    it('matches Glide asset routes and cached Glide files', () => {
        const encoded = btoa('assets/images/team photo.jpg').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

        expect(match(`/img/asset/${encoded}/team-photo.jpg?w=600&s=abc`)).toEqual(['page_builder.a.cards.b.image']);
        expect(match('/img/containers/assets/images/team%20photo.jpg/2f1c.webp')).toEqual([
            'page_builder.a.cards.b.image',
        ]);
    });

    it('does not match other files', () => {
        expect(match('/assets/images/team photo.jpg.webp')).toEqual([]);
        expect(match('/about-us')).toEqual([]);
    });

    it('tells external and fragment links apart from the site’s pages', () => {
        const links: FieldMap = {
            ref: 'entry::1',
            fields: {
                external: {
                    label: 'External',
                    type: 'link',
                    urls: ['https://example.com', 'https://other.test/about'],
                },
                anchor: { label: 'Anchor', type: 'link', urls: ['#contact'] },
                mail: { label: 'Mail', type: 'link', urls: ['mailto:hi@site.test'] },
            },
            sets: {},
        };
        const matchLink = createUrlMatcher(links, 'https://site.test/page');

        expect(matchLink('/')).toEqual([]);
        expect(matchLink('/about')).toEqual([]);
        expect(matchLink('/page')).toEqual([]);
        expect(matchLink('https://example.com/')).toEqual(['external']);
        expect(matchLink('https://other.test/about/')).toEqual(['external']);
        expect(matchLink('#contact')).toEqual(['anchor']);
        expect(matchLink('mailto:hi@site.test')).toEqual(['mail']);
    });

    it('matches players, thumbnails and watch links by the video id, on its provider’s hosts only', () => {
        const videos: FieldMap = {
            ref: 'entry::1',
            fields: {
                video: { label: 'Video', type: 'video', videos: ['youtube:aqz-KE-bpKQ'] },
                film: { label: 'Film', type: 'video', videos: ['vimeo:76979871'] },
                file: { label: 'File', type: 'video', urls: ['/media/film.mp4'] },
            },
            sets: {},
        };
        const matchVideo = createUrlMatcher(videos, 'https://site.test/page');

        expect(matchVideo('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?start=10')).toEqual(['video']);
        expect(matchVideo('https://www.youtube.com/embed/aqz-KE-bpKQ?autoplay=1')).toEqual(['video']);
        expect(matchVideo('https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg')).toEqual(['video']);
        expect(matchVideo('https://m.youtube.com/watch?feature=share&v=aqz-KE-bpKQ')).toEqual(['video']);
        expect(matchVideo('https://youtu.be/aqz-KE-bpKQ')).toEqual(['video']);
        expect(matchVideo('https://player.vimeo.com/video/76979871?dnt=1')).toEqual(['film']);
        expect(matchVideo('https://vimeo.com/76979871')).toEqual(['film']);
        expect(matchVideo('https://site.test/media/film.mp4')).toEqual(['file']);
    });

    it('matches no video in other sites’ URLs, other ids or the other provider', () => {
        const videos: FieldMap = {
            ref: 'entry::1',
            fields: {
                video: { label: 'Video', type: 'video', videos: ['youtube:aqz-KE-bpKQ'] },
                film: { label: 'Film', type: 'video', videos: ['vimeo:76979871'] },
            },
            sets: {},
        };
        const matchVideo = createUrlMatcher(videos, 'https://site.test/page');

        for (const url of [
            '/logo.png?v=aqz-KE-bpKQ',
            '/logo.png?v=76979871',
            '/orders/76979871',
            'https://maps.example.com/embed/76979871',
            'https://maps.example.com/embed/aqz-KE-bpKQ',
            'https://notyoutube.com/embed/aqz-KE-bpKQ',
            'https://i.ytimg.com/vi/aqz-KE-bpKQ2/hqdefault.jpg',
            'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'https://i.ytimg.com/vi/76979871/hqdefault.jpg',
            'https://vimeo.com/aqz-KE-bpKQ',
            'https://vimeo.com/search?v=aqz-KE-bpKQ',
        ]) {
            expect(matchVideo(url), url).toEqual([]);
        }
    });
});

describe('parseConfig', () => {
    const outline = { color: 'oklch(0.6 0.2 30)', labelColor: '#fff', haloColor: null, offset: 3 };

    it('reads the config InjectOverlay writes', () => {
        expect(parseConfig(JSON.stringify({ map, outline }))).toEqual({ map, outline });
    });

    it('rejects text that is not a config', () => {
        expect(parseConfig(undefined)).toBeNull();
        expect(parseConfig('not json')).toBeNull();
        expect(parseConfig(JSON.stringify({ map: { ref: 'x' }, outline }))).toBeNull();
    });

    it('rejects maps whose fields or sets the overlay would trip over', () => {
        const fields = (field: unknown) => JSON.stringify({ map: { ...map, fields: { title: field } }, outline });

        expect(parseConfig(fields(null))).toBeNull();
        expect(parseConfig(fields({ label: 'Title' }))).toBeNull();
        expect(parseConfig(fields({ label: 'Title', type: 'text', urls: '/about' }))).toBeNull();
        expect(parseConfig(fields({ label: 'Title', type: 'text', assets: [1] }))).toBeNull();
        expect(parseConfig(fields({ label: 'Video', type: 'video', videos: 'abc' }))).toBeNull();
        expect(
            parseConfig(JSON.stringify({ map: { ...map, sets: { a: { label: 'A', type: 'a' } } }, outline })),
        ).toBeNull();
    });

    it('rejects outline values that could leave the stylesheet', () => {
        const color = 'red}</style><img src=x onerror=alert(1)><style>';

        expect(parseConfig(JSON.stringify({ map, outline: { ...outline, color } }))).toBeNull();
        expect(parseConfig(JSON.stringify({ map, outline: { ...outline, haloColor: 'red; }' } }))).toBeNull();
        expect(parseConfig(JSON.stringify({ map, outline: { ...outline, offset: '3px; }' } }))).toBeNull();
    });
});

describe('isParentMessage', () => {
    const envelope = { source: 'statamic-better-live-preview', version: 1 };
    const outline = { color: '#2563eb', labelColor: '#fff', haloColor: null, offset: 3 };

    it('accepts what the CP sends', () => {
        expect(isParentMessage({ ...envelope, type: 'init', inspect: true })).toBe(true);
        expect(isParentMessage({ ...envelope, type: 'inspect', enabled: false })).toBe(true);
        expect(isParentMessage({ ...envelope, type: 'inspect', enabled: true })).toBe(true);
        expect(isParentMessage({ ...envelope, type: 'highlight', path: 'title', reveal: false })).toBe(true);
        expect(isParentMessage({ ...envelope, type: 'highlight', path: null, reveal: true })).toBe(true);
        expect(isParentMessage({ ...envelope, type: 'config', config: { map, outline } })).toBe(true);
        expect(isParentMessage({ ...envelope, type: 'focus' })).toBe(true);
    });

    it('rejects anything else', () => {
        expect(isParentMessage('init')).toBe(false);
        expect(isParentMessage({ ...envelope, type: 'init' })).toBe(false);
        expect(isParentMessage({ ...envelope, type: 'inspect', enabled: 'false' })).toBe(false);
        expect(isParentMessage({ ...envelope, type: 'highlight', path: ['title'], reveal: false })).toBe(false);
        expect(isParentMessage({ ...envelope, type: 'highlight', path: 'title' })).toBe(false);
        expect(isParentMessage({ source: 'other', version: 1, type: 'init', inspect: true })).toBe(false);
        expect(isParentMessage({ source: 'other', version: 1, type: 'focus' })).toBe(false);
        expect(isParentMessage({ ...envelope, type: 'config' })).toBe(false);
        expect(
            isParentMessage({ ...envelope, type: 'config', config: { map, outline: { ...outline, color: 'red}' } } }),
        ).toBe(false);
    });
});
