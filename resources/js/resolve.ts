/**
 * Turns a preview path, which names rows by row id (`page_builder.a1b2.title`), into the path
 * of the publish form's values (`page_builder.3.title`, `body.2.attrs.values.caption`).
 * The CP gives every replicator and grid row an `_id` and every Bard set an `attrs.id`.
 * Related entries are plain ids in their entries field: `related.0.excerpt`, the excerpt of the
 * entry stored first, resolves to `related`.
 */
export interface Resolved {
    /** The publish values path, with indices. */
    path: string;
    /** Whether the path ends at a row (a set or grid row) rather than a field. */
    row: boolean;
    /** The id of the related entry the path points into. */
    item?: string;
}

/**
 * Whether a preview path is nearer its form field than another that resolves to the same one:
 * the field itself (`related`) before a related entry (`related.0`) before one of its fields.
 */
export function isNearer(path: string, than: string | undefined): boolean {
    return than === undefined || path.split('.').length < than.split('.').length;
}

/** The link to a related entry's edit page (`/cp/collections/pages/entries/<id>`) in its entries field. */
export function relatedEntryLink(field: ParentNode, id: string): HTMLAnchorElement | null {
    if (!id) return null;

    for (const link of field.querySelectorAll<HTMLAnchorElement>('.related-item a[href]')) {
        const segments = pathSegments(link.href);
        // A hidden link (a collapsed field) is no use to focus; the caller falls back to the field's control.
        if (segments.at(-2) === 'entries' && segments.at(-1) === id && link.checkVisibility?.() !== false) return link;
    }

    return null;
}

function pathSegments(url: string): string[] {
    try {
        return new URL(url).pathname.replace(/\/+$/, '').split('/').map(decodeURIComponent);
    } catch {
        return [];
    }
}

export function resolvePath(values: unknown, path: string): Resolved | null {
    let current = values;
    const resolved: string[] = [];
    let row = false;

    for (const segment of path.split('.')) {
        row = false;

        if (Array.isArray(current)) {
            let index = current.findIndex((item) => rowId(item) === segment);
            if (index === -1 && /^\d+$/.test(segment)) index = Number(segment);
            if (index < 0 || index >= current.length) return null;

            const item: unknown = current[index];
            if (typeof item !== 'object' || item === null)
                return { path: resolved.join('.'), row: false, item: String(item) };

            resolved.push(String(index));
            row = true;

            if (isBardSet(item)) {
                resolved.push('attrs', 'values');
                current = item.attrs.values;
            } else {
                current = item;
            }
        } else if (isRecord(current) && Object.hasOwn(current, segment)) {
            resolved.push(segment);
            current = current[segment];
        } else {
            return null;
        }
    }

    // A Bard set path stops before `attrs.values`.
    if (row && resolved.at(-1) === 'values') resolved.splice(-2);

    return { path: resolved.join('.'), row };
}

function rowId(item: unknown): unknown {
    if (!isRecord(item)) return undefined;
    if (isBardSet(item)) return item.attrs.id;
    return item._id;
}

function isBardSet(item: unknown): item is { type: 'set'; attrs: { id?: string; values: Record<string, unknown> } } {
    return isRecord(item) && item.type === 'set' && isRecord(item.attrs) && isRecord(item.attrs.values);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
