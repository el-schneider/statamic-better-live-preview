/**
 * Decodes the hidden payloads that src/Stega.php appends (the format of @vercel/stega's
 * vercelStegaEncode): four U+200B, then each UTF-8 byte of a JSON value as four base-4
 * digits written with the characters below.
 */
import type { BlockPosition } from './types';

const DIGITS = ['\u200B', '\u200C', '\u200D', '\uFEFF'];
const PREFIX = '\u200B\u200B\u200B\u200B';
const RUN = /(?:\u200B|\u200C|\u200D|\uFEFF){8,}/g;

export interface Payload {
    path: string;
    /** The block, for text in a Bard field. */
    at?: BlockPosition;
}

export interface Decoded {
    /** The text without payloads. */
    text: string;
    /** Each payload with the offset in `text` where it was, and where its run of zero-width characters ends in the text as given. */
    payloads: { payload: Payload; offset: number; rawEnd: number }[];
}

/** Whether the text may hold a payload: a quick test before decoding. */
export function mayHavePayload(text: string): boolean {
    return text.includes(PREFIX);
}

/** Returns null when the text holds no payload, so callers leave it untouched. */
export function decode(text: string): Decoded | null {
    if (!mayHavePayload(text)) return null;

    const payloads: Decoded['payloads'] = [];
    let cleaned = '';
    let last = 0;

    let stripped = false;

    for (const match of text.matchAll(RUN)) {
        const start = payloadStart(match[0]);
        // A payload that a template cut short (`truncate`, `limit`) is removed without a mapping.
        const cut = start === -1 ? match[0].indexOf(PREFIX) : start;
        if (cut === -1) continue;

        // Run characters before the payload (say, a zero-width joiner of the text itself) stay.
        cleaned += text.slice(last, match.index + cut);
        for (const digits of start === -1 ? [] : splitPayloads(match[0].slice(start))) {
            const payload = parse(digits);
            if (payload) payloads.push({ payload, offset: cleaned.length, rawEnd: match.index + match[0].length });
        }
        last = match.index + match[0].length;
        stripped = true;
    }

    if (!stripped) return null;

    return { text: cleaned + text.slice(last), payloads };
}

/** The payload starts at a prefix that a whole number of encoded bytes follows. */
function payloadStart(run: string): number {
    for (let start = run.indexOf(PREFIX); start !== -1; start = run.indexOf(PREFIX, start + 1)) {
        if ((run.length - start) % 4 === 0) return start;
    }

    return -1;
}

/**
 * Values side by side (`{{ a }}{{ b }}`) leave one run of payloads. Each starts with the prefix,
 * which as an encoded byte is 0x00, and that never occurs in JSON.
 */
function splitPayloads(run: string): string[] {
    const digits: string[] = [];
    let begin = 0;

    for (let at = 4; at <= run.length; at += 4) {
        if (at === run.length || run.startsWith(PREFIX, at)) {
            digits.push(run.slice(begin + 4, at));
            begin = at;
        }
    }

    return digits;
}

function parse(digits: string): Payload | null {
    const bytes = new Uint8Array(digits.length / 4);

    for (let i = 0; i < bytes.length; i++) {
        let byte = 0;
        for (let d = 0; d < 4; d++) byte = (byte << 2) | DIGITS.indexOf(digits[i * 4 + d]);
        bytes[i] = byte;
    }

    try {
        const value: unknown = JSON.parse(new TextDecoder().decode(bytes));

        return isPayload(value) ? value : null;
    } catch {
        return null;
    }
}

function isPayload(value: unknown): value is Payload {
    if (typeof value !== 'object' || value === null) return false;
    const { path, at } = value as Record<string, unknown>;

    return typeof path === 'string' && (at === undefined || (Array.isArray(at) && at.every(Number.isInteger)));
}
