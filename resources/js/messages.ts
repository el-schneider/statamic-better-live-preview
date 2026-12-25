import type { FrameMessage } from './types';

/** Any page the preview frame navigates to can post to the CP; only well-formed messages count. */
export function isFrameMessage(data: unknown): data is FrameMessage {
    if (typeof data !== 'object' || data === null) return false;
    const message = data as Record<string, unknown>;
    if (message.source !== 'statamic-better-live-preview' || message.version !== 1) return false;
    if (typeof message.ref !== 'string') return false;

    return (
        (message.type === 'ready' &&
            Array.isArray(message.paths) &&
            message.paths.every((path) => typeof path === 'string') &&
            (message.needsConfig === undefined || typeof message.needsConfig === 'boolean')) ||
        (message.type === 'select' &&
            typeof message.path === 'string' &&
            (message.at === undefined ||
                (Array.isArray(message.at) &&
                    message.at.every((index: unknown) => Number.isInteger(index) && (index as number) >= 0))))
    );
}
