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
        $components: { register: () => {} },
        $events: { $on: () => {} },
        $fieldActions: { add: (binding: string) => fieldActions.push(binding) },
    });
    await import('./cp');
    boot();
});

it('offers Show in preview on the fieldtypes the preview maps', () => {
    expect(fieldActions).toEqual(expect.arrayContaining(['list-fieldtype', 'table-fieldtype']));
});
