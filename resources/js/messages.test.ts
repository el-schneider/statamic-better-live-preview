import { describe, expect, it } from 'vite-plus/test';
import { isFrameMessage } from './messages';

const envelope = { source: 'statamic-better-live-preview', version: 1 };

describe('isFrameMessage', () => {
    it('accepts what the overlay sends', () => {
        expect(isFrameMessage({ ...envelope, type: 'ready', ref: 'entry::1', paths: ['title'] })).toBe(true);
        expect(isFrameMessage({ ...envelope, type: 'ready', ref: '', paths: [], needsConfig: true })).toBe(true);
        expect(isFrameMessage({ ...envelope, type: 'select', ref: 'entry::1', path: 'title' })).toBe(true);
        expect(isFrameMessage({ ...envelope, type: 'select', ref: 'entry::1', path: 'body', at: [2, 0] })).toBe(true);
    });

    it('rejects messages the CP would trip over', () => {
        expect(isFrameMessage(null)).toBe(false);
        expect(isFrameMessage({ ...envelope, type: 'ready', ref: 1, paths: [] })).toBe(false);
        expect(isFrameMessage({ ...envelope, type: 'ready', ref: 'entry::1', paths: 'title' })).toBe(false);
        expect(isFrameMessage({ ...envelope, type: 'ready', ref: 'entry::1', paths: [{}] })).toBe(false);
        expect(isFrameMessage({ ...envelope, type: 'ready', ref: 'entry::1', paths: [], needsConfig: 'yes' })).toBe(
            false,
        );
        expect(isFrameMessage({ ...envelope, type: 'select', ref: 'entry::1' })).toBe(false);
        for (const at of [2, ['2'], [-1], [0.5], null]) {
            expect(isFrameMessage({ ...envelope, type: 'select', ref: 'entry::1', path: 'body', at })).toBe(false);
        }
        expect(isFrameMessage({ ...envelope, version: 2, type: 'select', ref: 'entry::1', path: 'title' })).toBe(false);
    });
});
