// @vitest-environment happy-dom
import { beforeAll, expect, it, vi } from 'vite-plus/test';

// The CP provides Vue as a global; the Statamic Vite plugin resolves `vue` to it.
await vi.hoisted(async () => {
    vi.stubGlobal('Vue', await import('@vue/runtime-dom'));
});
vi.mock('./Toggle.vue', () => ({ default: {} }));
vi.mock('./FollowToggle.vue', () => ({ default: {} }));

const fieldActions: string[] = [];
let boot = () => {};

beforeAll(async () => {
    vi.stubGlobal('__', (key: string) => key);
    vi.stubGlobal('Statamic', {
        booting: (callback: () => void) => (boot = callback),
        $config: { get: () => ({ fieldtypes: ['text', 'toggle', 'video', 'acme_rating'] }) },
        $bard: { addExtension: () => {} },
        $components: { register: () => {} },
        $events: { $on: () => {} },
        $fieldActions: { add: (binding: string) => fieldActions.push(binding) },
    });
    await import('./cp');
    boot();
});

it('offers Show in preview on every fieldtype, since the field attribute can map any of them', () => {
    expect(fieldActions).toEqual(
        expect.arrayContaining(['text-fieldtype', 'toggle-fieldtype', 'video-fieldtype', 'acme_rating-fieldtype']),
    );
});
