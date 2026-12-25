import { describe, expect, it } from 'vite-plus/test';
import { blockAt, type BardNode } from './bard';

/** A node with ProseMirror's sizes: a character counts 1, a node its content and both its ends. */
type Node = BardNode & { size: number };

function node(name: string, ...children: Node[]): Node {
    return {
        type: { name },
        childCount: children.length,
        isTextblock: ['paragraph', 'heading', 'codeBlock'].includes(name),
        size: children.reduce((size, child) => size + child.size, 2),
        forEach(callback) {
            let offset = 0;
            for (const child of children) {
                callback(child, offset);
                offset += child.size;
            }
        },
    };
}
const text = (value: string): Node => ({ ...node('text'), size: value.length });

describe('blockAt', () => {
    // The document of the PreviewEncoder test in tests/Feature/LivePreviewTest.php.
    const doc = node(
        'doc',
        node('paragraph'),
        node('heading', text('Title')), // before 2, size 7
        node('paragraph'), // 9
        node('set'), // 11
        node(
            'bulletList', // 13
            node('listItem', node('paragraph', text('One'))), // 14, paragraph 15, size 7
            node(
                'listItem',
                node('paragraph', text('Two')),
                node('bulletList', node('listItem', node('paragraph', text('Deep')))),
            ), // 21
        ),
    );

    it('finds blocks by their position, without counting empty paragraphs', () => {
        expect(blockAt(doc, [0])).toBe(2);
        expect(blockAt(doc, [2, 0, 0])).toBe(15);
        expect(blockAt(doc, [2, 1, 0])).toBe(22);
        expect(blockAt(doc, [2, 1, 1, 0, 0])).toBe(29);
    });

    it('finds nothing where no text block is (anymore)', () => {
        expect(blockAt(doc, [3])).toBeNull();
        expect(blockAt(doc, [2, 5, 0])).toBeNull();
        expect(blockAt(doc, [1])).toBeNull();
        expect(blockAt(doc, [])).toBeNull();
    });
});
