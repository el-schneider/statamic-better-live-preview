import type { FieldInfo, FieldMap, OverlayConfig, SetInfo } from './types';

/** InjectOverlay's colour pattern: the outline values end up in a stylesheet. */
const COLOR =
    /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([0-9a-z.,%\s/+-]+\))$/i;

/**
 * Reads the config script. The page may hold an element with the same id before it (user
 * content, a widget), so the config is checked as untrusted input.
 */
export function parseConfig(text: string | null | undefined): OverlayConfig | null {
    let value: unknown;
    try {
        value = JSON.parse(text ?? 'null');
    } catch {
        return null;
    }

    if (!isRecord(value) || !isRecord(value.map) || !isRecord(value.outline)) return null;
    const { map, outline } = value;
    const isColor = (color: unknown) => typeof color === 'string' && COLOR.test(color);

    if (typeof map.ref !== 'string' || !isRecord(map.fields) || !isRecord(map.sets)) return null;
    if (!isColor(outline.color) || !isColor(outline.labelColor)) return null;
    if (outline.haloColor !== null && !isColor(outline.haloColor)) return null;
    if (typeof outline.offset !== 'number' || !(outline.offset >= 0 && outline.offset <= 12)) return null;

    return value as unknown as OverlayConfig;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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
