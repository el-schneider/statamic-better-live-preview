// Shared between the preview overlay and the CP. Types only: a shared runtime module
// would become a chunk both bundles import, and the overlay must stay one inlinable file.

/** Everything the overlay needs: inlined into the page by InjectOverlay, or sent by the CP to headless pages. */
export interface OverlayConfig {
    map: FieldMap;
    /** Validated on the server and by parseConfig(); sites can still override them with the custom properties in overlay.ts. */
    outline: { color: string; labelColor: string; haloColor: string | null; offset: number };
}

/** Mirrors the field map PreviewEncoder builds. Paths name rows by row id. */
export interface FieldMap {
    ref: string;
    fields: Record<string, FieldInfo>;
    sets: Record<string, SetInfo>;
}

export interface FieldInfo {
    label: string;
    type: string;
    /** The innermost set (row) the field belongs to. */
    set?: string;
    /** Where linked items render, for matching `<a href>`, `<img src>` and the like. */
    urls?: string[];
    /** Asset ids (`container::path`), for matching Glide URLs. */
    assets?: string[];
    /** `youtube:<id>` and `vimeo:<id>`, for matching players, thumbnails and watch links on those sites. */
    videos?: string[];
}

export interface SetInfo {
    label: string;
    /** The set handle; grid rows have none. */
    type: string;
    /** The replicator, Bard or grid field that holds the set. */
    parent: string;
    /** The set around that field, for nested sets. */
    set?: string;
}

/**
 * The Live Preview frame and the CP talk over postMessage with this protocol. The CP only
 * accepts messages from the Live Preview iframe's window and origin; the overlay only from
 * its parent, answering to the origin that sent `init`.
 *
 * A headless overlay has no config of its own: it sets `needsConfig` on `ready`, and the CP
 * answers with `config`. It asks again after Statamic updated the content and when the page
 * holds paths its map does not know.
 */
interface Envelope {
    source: 'statamic-better-live-preview';
    version: 1;
}

/** Preview overlay → CP. */
export type FrameMessage = Envelope &
    (
        | { type: 'ready'; ref: string; paths: string[]; needsConfig?: boolean }
        | { type: 'select'; ref: string; path: string }
    );

/** CP → preview overlay. */
export type ParentMessage = Envelope &
    (
        | { type: 'init'; inspect: boolean }
        | { type: 'config'; config: OverlayConfig }
        | { type: 'inspect'; enabled: boolean }
        | { type: 'highlight'; path: string | null; reveal: boolean }
        /** Focus moved from the CP into the frame, maybe with a click into an iframe of the page (a video player). */
        | { type: 'focus' }
    );

/** A message without its envelope. */
export type Body<Message> = Message extends unknown ? Omit<Message, keyof Envelope> : never;
