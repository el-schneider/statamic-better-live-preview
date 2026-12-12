import type { FieldInfo, FieldMap, SetInfo } from './types';

/** Labels from the outermost field down to the target: `Page builder › Article › Title`. */
export function breadcrumb(map: FieldMap, path: string): string[] {
    const parts: string[] = [];
    let set: SetInfo | undefined = map.sets[path];
    let field: FieldInfo | undefined = set ? undefined : map.fields[path];

    while (set || field) {
        if (set) {
            parts.unshift(set.label);
            field = map.fields[set.parent];
            set = undefined;
        } else if (field) {
            parts.unshift(field.label);
            set = field.set ? map.sets[field.set] : undefined;
            field = undefined;
        }
    }

    return parts;
}

/** The set's own fields (not those of nested sets) that render as media or as links. */
export function setFieldsOfKind(map: FieldMap, set: string, kind: 'media' | 'link'): string[] {
    return Object.entries(map.fields)
        .filter(
            ([, field]) =>
                field.set === set &&
                (kind === 'media' ? field.type === 'assets' : !!field.urls?.length && field.type !== 'assets'),
        )
        .map(([path]) => path);
}

/**
 * Finds the fields whose assets or linked items a URL points to. Matches direct URLs by
 * path, Glide cache URLs by the asset path inside them and Glide asset routes by their
 * base64url-encoded `container/path` segment.
 */
export function createUrlMatcher(map: FieldMap, base: string): (url: string) => string[] {
    const byPath = new Map<string, string[]>();
    const assets: { field: string; path: string; id: string }[] = [];

    for (const [field, info] of Object.entries(map.fields)) {
        for (const url of info.urls ?? []) {
            const key = pathOf(url, base);
            if (key !== null) byPath.set(key, [...(byPath.get(key) ?? []), field]);
        }
        for (const id of info.assets ?? []) {
            const [container, ...rest] = id.split('::');
            assets.push({ field, path: '/' + rest.join('::'), id: `${container}/${rest.join('::')}` });
        }
    }

    return (url) => {
        const path = pathOf(url, base);
        if (path === null) return [];

        const fields = new Set(byPath.get(path) ?? []);
        const segments = path.split('/').map(fromBase64Url);

        for (const asset of assets) {
            if (fields.has(asset.field)) continue;
            if (containsPath(path, asset.path) || segments.includes(asset.id)) fields.add(asset.field);
        }

        return [...fields];
    };
}

function pathOf(url: string, base: string): string | null {
    try {
        const pathname = decodeURIComponent(new URL(url, base).pathname);

        return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    } catch {
        return null;
    }
}

/** `/img/containers/assets/hero.jpg/abc.webp` contains `/hero.jpg`; `/hero.jpg.webp` does not. */
function containsPath(haystack: string, needle: string): boolean {
    for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
        const next = haystack[at + needle.length];
        if (next === undefined || next === '/') return true;
    }

    return false;
}

function fromBase64Url(segment: string): string | null {
    if (!/^[A-Za-z0-9_-]{8,}={0,2}$/.test(segment)) return null;

    try {
        const binary = atob(segment.replace(/-/g, '+').replace(/_/g, '/'));

        return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    } catch {
        return null;
    }
}
