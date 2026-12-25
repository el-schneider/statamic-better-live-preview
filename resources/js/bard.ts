/** Finds the Bard text block that a preview position names, in the editor that holds it. */
import type { BlockPosition } from './types';

/** The part of a ProseMirror node used here. */
export interface BardNode {
    type: { name: string };
    childCount: number;
    isTextblock: boolean;
    forEach(callback: (child: BardNode, offset: number) => void): void;
}

/** The part of a Tiptap editor used here. */
export interface BardEditor {
    state: { doc: BardNode };
    view: { dom: HTMLElement; nodeDOM(position: number): Node | null; focus(): void };
    commands: { setTextSelection(position: number): boolean };
}

const editors = new Set<BardEditor>();

/** Collects the form's editors through Bard's extension API. */
export function registerBardExtension(): void {
    Statamic.$bard.addExtension(({ tiptap }) =>
        tiptap.core.Extension.create({
            name: 'betterLivePreview',
            onCreate() {
                editors.add(this.editor);
            },
            onDestroy() {
                editors.delete(this.editor);
            },
        }),
    );
}

export interface Block {
    element: HTMLElement;
    /** Puts the cursor at the start of the block, without scrolling. */
    focus(): void;
}

/** The block in the editor whose element passes the test; null when the editor or the block is gone. */
export function findBlock(isEditor: (element: HTMLElement) => boolean, at: BlockPosition): Block | null {
    const editor = [...editors].find(({ view }) => isEditor(view.dom));
    const position = editor ? blockAt(editor.state.doc, at) : null;
    const element = position === null ? null : editor?.view.nodeDOM(position);
    if (!editor || position === null || !(element instanceof HTMLElement)) return null;

    return {
        element,
        focus() {
            // Inside the block, not before it.
            editor.commands.setTextSelection(position + 1);
            editor.view.focus();
        },
    };
}

/** The document position before the block, or null when no text block is there (anymore). */
export function blockAt(doc: BardNode, at: BlockPosition): number | null {
    let node = doc;
    // A node's content starts one after the node itself; the document's starts at 0.
    let position = -1;

    for (const index of at) {
        const children: { node: BardNode; position: number }[] = [];
        node.forEach((child, offset) => {
            if (!isEmptyTextblock(child)) children.push({ node: child, position: position + 1 + offset });
        });
        if (index >= children.length) return null;

        ({ node, position } = children[index]);
    }

    return node.isTextblock ? position : null;
}

/** Not counted: `remove_empty_nodes` keeps these from the preview. PreviewEncoder skips the same nodes. */
function isEmptyTextblock(node: BardNode): boolean {
    return (node.type.name === 'paragraph' || node.type.name === 'heading') && node.childCount === 0;
}
