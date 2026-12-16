// @vitest-environment happy-dom
import { describe, expect, it } from 'vite-plus/test';
import { isNearer, relatedEntryLink, resolvePath } from './resolve';

// Publish form values as Statamic 6 holds them.
const values = {
    title: 'Home',
    seo: { description: 'Text' },
    page_builder: [
        { _id: 'hero-1', type: 'hero', heading: 'Hello' },
        {
            _id: 'story',
            type: 'text_image',
            text: [
                { type: 'paragraph', content: [] },
                { type: 'set', attrs: { id: 'quote-1', values: { type: 'quote', quote: 'Q' } } },
            ],
            items: [{ _id: 'q-1', question: 'Why?' }],
        },
    ],
};

describe('resolvePath', () => {
    it('maps row ids to the current indices', () => {
        expect(resolvePath(values, 'page_builder.story.items.q-1.question')).toEqual({
            path: 'page_builder.1.items.0.question',
            row: false,
        });
    });

    it('enters Bard sets through attrs.values', () => {
        expect(resolvePath(values, 'page_builder.story.text.quote-1.quote')?.path).toBe(
            'page_builder.1.text.1.attrs.values.quote',
        );
    });

    it('resolves rows themselves, Bard sets without attrs.values', () => {
        expect(resolvePath(values, 'page_builder.hero-1')).toEqual({ path: 'page_builder.0', row: true });
        expect(resolvePath(values, 'page_builder.story.text.quote-1')).toEqual({
            path: 'page_builder.1.text.1',
            row: true,
        });
    });

    it('follows reordering, since ids stay with their rows', () => {
        const reordered = { ...values, page_builder: [...values.page_builder].reverse() };

        expect(resolvePath(reordered, 'page_builder.hero-1.heading')?.path).toBe('page_builder.1.heading');
    });

    it('falls back to indices for rows without an id', () => {
        expect(resolvePath({ rows: [{ a: 1 }, { a: 2 }] }, 'rows.1.a')?.path).toBe('rows.1.a');
    });

    it('resolves fields of related entries to their entries field', () => {
        const related = { ...values, related: ['id-1', 'id-2'] };

        expect(resolvePath(related, 'related.1.excerpt')).toEqual({ path: 'related', row: false, item: 'id-2' });
        expect(resolvePath(related, 'related.1')).toEqual({ path: 'related', row: false, item: 'id-2' });
        expect(
            resolvePath({ page_builder: [{ _id: 'team', members: ['id-1'] }] }, 'page_builder.team.members.0.bio'),
        ).toEqual({
            path: 'page_builder.0.members',
            row: false,
            item: 'id-1',
        });
    });

    it('returns null for fields the form does not have', () => {
        expect(resolvePath(values, 'page_builder.gone.heading')).toBeNull();
        expect(resolvePath(values, 'missing')).toBeNull();
    });

    it('ignores inherited keys', () => {
        expect(resolvePath(values, 'constructor')).toBeNull();
        expect(resolvePath(values, 'seo.toString')).toBeNull();
    });
});

describe('isNearer', () => {
    it('prefers the field itself, then a related entry, then one of its fields', () => {
        expect(isNearer('related', 'related.0')).toBe(true);
        expect(isNearer('related.0', 'related.0.title')).toBe(true);
        expect(isNearer('related.1.title', 'related.0.title')).toBe(false);
        expect(isNearer('related.0.title', undefined)).toBe(true);
    });
});

describe('relatedEntryLink', () => {
    const field = document.createElement('div');
    field.innerHTML = `
        <div data-ui-field-header><a href="/cp/collections/pages/entries/id-2">Help</a></div>
        <div class="related-item"><a href="/cp/collections/pages/entries/id-1">One</a></div>
        <div class="related-item"><a href="/cp/collections/pages/entries/%C3%BCber-2">Über</a></div>
        <div class="related-item"><a href="/cp/collections/pages/entries/id-2/">Two</a></div>
        <div class="related-item" style="display: none"><a href="/cp/collections/pages/entries/id-3">Three</a></div>`;
    document.body.append(field);

    it('finds the related entry by the id its edit link ends in', () => {
        expect(relatedEntryLink(field, 'id-2')?.textContent).toBe('Two');
        expect(relatedEntryLink(field, 'über-2')?.textContent).toBe('Über');
    });

    it('finds nothing for empty, partial or unknown ids', () => {
        expect(relatedEntryLink(field, '')).toBeNull();
        expect(relatedEntryLink(field, 'id')).toBeNull();
        expect(relatedEntryLink(field, 'pages')).toBeNull();
    });

    it('finds no hidden link', () => {
        expect(relatedEntryLink(field, 'id-3')).toBeNull();
    });
});
