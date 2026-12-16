import type { FieldInfo, FieldMap, OverlayConfig, ParentMessage } from './types';

const YOUTUBE_HOST = /(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com)$/;
const WATCH_HOST = /(?:^|\.)youtube(?:-nocookie)?\.com$/;
const VIMEO_HOST = /(?:^|\.)vimeo\.com$/;

/** InjectOverlay's colour pattern: the outline values end up in a stylesheet. */
const COLOR =
    /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([0-9a-z.,%\s/+-]+\))$/i;

/**
 * Reads the config script. The page may hold an element with the same id before it (user
 * content, a widget), so the config is checked as untrusted input.
 */
export function parseConfig(text: string | null | undefined): OverlayConfig | null {
    try {
        return toConfig(JSON.parse(text ?? 'null'));
    } catch {
        return null;
    }
}

/** The config the script or the CP's `config` message holds, or null when it is malformed. */
function toConfig(value: unknown): OverlayConfig | null {
    if (!isRecord(value) || !isRecord(value.map) || !isRecord(value.outline)) return null;
    const { map, outline } = value;
    const isColor = (color: unknown) => typeof color === 'string' && COLOR.test(color);

    if (typeof map.ref !== 'string' || !isRecord(map.fields) || !isRecord(map.sets)) return null;
    if (!Object.values(map.fields).every(isFieldInfo) || !Object.values(map.sets).every(isSetInfo)) return null;
    if (!isColor(outline.color) || !isColor(outline.labelColor)) return null;
    if (outline.haloColor !== null && !isColor(outline.haloColor)) return null;
    if (typeof outline.offset !== 'number' || !(outline.offset >= 0 && outline.offset <= 12)) return null;

    return value as unknown as OverlayConfig;
}

function isFieldInfo(value: unknown): boolean {
    const strings = (list: unknown) =>
        list === undefined || (Array.isArray(list) && list.every((item) => typeof item === 'string'));

    return (
        isRecord(value) &&
        typeof value.label === 'string' &&
        typeof value.type === 'string' &&
        (value.set === undefined || typeof value.set === 'string') &&
        strings(value.urls) &&
        strings(value.assets) &&
        strings(value.videos)
    );
}

function isSetInfo(value: unknown): boolean {
    return (
        isRecord(value) &&
        typeof value.label === 'string' &&
        typeof value.type === 'string' &&
        typeof value.parent === 'string' &&
        (value.set === undefined || typeof value.set === 'string')
    );
}

/** Paths come from the page; `toString` must not find Object.prototype's. */
function own<T>(record: Record<string, T>, key: string): T | undefined {
    return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Labels from the outermost field down to the target: `Page builder › Article › Title`. */
export function breadcrumb(map: FieldMap, path: string): string[] {
    const parts: string[] = [];
    let set = own(map.sets, path);
    let field = set ? undefined : own(map.fields, path);

    while (set || field) {
        if (set) {
            parts.unshift(set.label);
            field = own(map.fields, set.parent);
            set = undefined;
        } else if (field) {
            parts.unshift(field.label);
            set = field.set ? own(map.sets, field.set) : undefined;
            field = undefined;
        }
    }

    return parts;
}

/** Assets and videos: their URLs are strong evidence, unlike links to pages the navigation may link to as well. */
export function isMediaField(field: FieldInfo | undefined): boolean {
    return field?.type === 'assets' || field?.type === 'video';
}

/** The set's own fields (not those of nested sets) that render as media or as links. */
export function setFieldsOfKind(map: FieldMap, set: string, kind: 'media' | 'link'): string[] {
    return Object.entries(map.fields)
        .filter(
            ([, field]) =>
                field.set === set &&
                (kind === 'media' ? isMediaField(field) : !!field.urls?.length && !isMediaField(field)),
        )
        .map(([path]) => path);
}

/**
 * Finds the fields whose assets, videos or linked items a URL points to. Matches direct URLs
 * by path, Glide cache URLs by the asset path inside them, Glide asset routes by their
 * base64url-encoded `container/path` segment, and players, thumbnails (`i.ytimg.com/vi/<id>/…`)
 * and watch links (`?v=<id>`) on YouTube's and Vimeo's hosts by the video id.
 */
export function createUrlMatcher(map: FieldMap, base: string): (url: string) => string[] {
    const byPath = new Map<string, string[]>();
    const assets: { field: string; path: string; id: string }[] = [];
    /** `youtube:<id>` and `vimeo:<id>` → fields. */
    const videos = new Map<string, string[]>();

    for (const [field, info] of Object.entries(map.fields)) {
        for (const url of info.urls ?? []) {
            const key = pathOf(url, base);
            if (key !== null) byPath.set(key, [...(byPath.get(key) ?? []), field]);
        }
        for (const id of info.assets ?? []) {
            const [container, ...rest] = id.split('::');
            assets.push({ field, path: '/' + rest.join('::'), id: `${container}/${rest.join('::')}` });
        }
        for (const video of info.videos ?? []) videos.set(video, [...(videos.get(video) ?? []), field]);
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

        if (videos.size) {
            for (const video of videoIds(new URL(url, base))) {
                for (const field of videos.get(video) ?? []) fields.add(field);
            }
        }

        return [...fields];
    };
}

/** Candidate ids of a YouTube or Vimeo URL: its path segments, and `?v=` on YouTube itself. */
function videoIds(url: URL): string[] {
    const provider = YOUTUBE_HOST.test(url.hostname) ? 'youtube' : VIMEO_HOST.test(url.hostname) ? 'vimeo' : null;
    if (!provider) return [];

    const ids = url.pathname.split('/');
    if (WATCH_HOST.test(url.hostname)) ids.push(url.searchParams.get('v')?.trim() ?? '');

    return ids.filter(Boolean).map((id) => `${provider}:${id}`);
}

/**
 * What a URL points to: the path on this site, the origin and path elsewhere, the whole URL for
 * other schemes (`mailto:`), and the fragment for links within the page (`#contact`).
 */
function pathOf(url: string, base: string): string | null {
    try {
        const parsed = new URL(url, base);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return parsed.href;

        let pathname = decodeURIComponent(parsed.pathname);
        if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
        const origin = parsed.origin === new URL(base).origin ? '' : parsed.origin;
        const fragment = url.trim().startsWith('#') ? parsed.hash : '';

        return origin + pathname + fragment;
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

/** Only the parent window can post here, but the parent may not be the CP. */
export function isParentMessage(data: unknown): data is ParentMessage {
    if (!isRecord(data) || data.source !== 'statamic-better-live-preview' || data.version !== 1) return false;

    return (
        (data.type === 'init' && typeof data.inspect === 'boolean') ||
        (data.type === 'config' && toConfig(data.config) !== null) ||
        (data.type === 'inspect' && typeof data.enabled === 'boolean') ||
        data.type === 'focus' ||
        (data.type === 'highlight' &&
            (data.path === null || typeof data.path === 'string') &&
            typeof data.reveal === 'boolean')
    );
}
