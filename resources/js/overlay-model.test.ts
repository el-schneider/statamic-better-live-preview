import { describe, expect, it } from 'vite-plus/test';
import { breadcrumb, createUrlMatcher, setFieldsOfKind } from './overlay-model';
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
});

describe('setFieldsOfKind', () => {
    it('finds a set’s media and link fields', () => {
        expect(setFieldsOfKind(map, 'page_builder.a.cards.b', 'media')).toEqual(['page_builder.a.cards.b.image']);
        expect(setFieldsOfKind(map, 'page_builder.a.cards.b', 'link')).toEqual(['page_builder.a.cards.b.entry']);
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
});
