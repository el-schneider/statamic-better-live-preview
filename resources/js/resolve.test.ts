import { describe, expect, it } from 'vite-plus/test';
import { resolvePath } from './resolve';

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

    it('returns null for fields the form does not have', () => {
        expect(resolvePath(values, 'page_builder.gone.heading')).toBeNull();
        expect(resolvePath(values, 'missing')).toBeNull();
    });

    it('ignores inherited keys', () => {
        expect(resolvePath(values, 'constructor')).toBeNull();
        expect(resolvePath(values, 'seo.toString')).toBeNull();
    });
});
