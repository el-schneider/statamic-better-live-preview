import { vercelStegaDecode, vercelStegaEncode } from '@vercel/stega';
import { describe, expect, it } from 'vite-plus/test';
import fixture from '../../tests/__fixtures__/stega.json';
import { decode } from './stega';

// tests/__fixtures__/stega.json comes from src/Stega.php (StegaTest checks it).
describe('stega', () => {
    it('writes payloads that @vercel/stega reads', () => {
        expect(vercelStegaDecode(`Hello${fixture.encoded}`)).toEqual(fixture.payload);
    });

    it('decodes payloads and strips them from the text', () => {
        const decoded = decode(`Hello${fixture.encoded} and bye${fixture.encoded}!`);

        expect(decoded?.text).toBe('Hello and bye!');
        expect(decoded?.payloads).toEqual([
            { payload: fixture.payload, offset: 5, rawEnd: 5 + fixture.encoded.length },
            { payload: fixture.payload, offset: 13, rawEnd: 13 + 2 * fixture.encoded.length },
        ]);
    });

    it('decodes payloads side by side, as `{{ a }}{{ b }}` renders them', () => {
        const second = { path: 'intro' };
        const decoded = decode(`Hello${fixture.encoded}${vercelStegaEncode(second)}!`);

        expect(decoded?.text).toBe('Hello!');
        expect(decoded?.payloads).toEqual([
            {
                payload: fixture.payload,
                offset: 5,
                rawEnd: 5 + fixture.encoded.length + vercelStegaEncode(second).length,
            },
            { payload: second, offset: 5, rawEnd: 5 + fixture.encoded.length + vercelStegaEncode(second).length },
        ]);
    });

    it('leaves text without payloads alone', () => {
        // A family emoji is joined with U+200D, one of the encoding's digits.
        expect(decode('Family 👨‍👩‍👧')).toBeNull();
    });

    it('keeps zero-width joiners of the text in front of a payload', () => {
        expect(decode(`👨‍${fixture.encoded}`)?.text).toBe('👨‍');
    });

    it('strips payloads that a template cut short, without a mapping', () => {
        const decoded = decode(`Truncated${fixture.encoded.slice(0, 41)}…`);

        expect(decoded).toEqual({ text: 'Truncated…', payloads: [] });
    });
});
