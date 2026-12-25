// What the Statamic CP provides at runtime to every addon script.
import type { BardEditor } from './bard';

declare global {
    function __(key: string, replacements?: Record<string, string | number>): string;

    interface PublishContainer {
        name: string;
        /** A ref since Statamic 6.15, a plain value before. */
        reference: string | null | { value: string | null };
        values: { value: unknown };
    }

    interface Tiptap {
        core: {
            Extension: {
                create(
                    config: { name: string; onCreate(): void; onDestroy(): void } & ThisType<{ editor: BardEditor }>,
                ): object;
            };
        };
    }

    const Statamic: {
        booting(callback: () => void): void;
        $config: {
            get(key: 'cpUrl'): string;
            /** Provided by the addon's ServiceProvider. */
            get(key: 'betterLivePreview'): { fieldtypes: string[] };
        };
        $bard: {
            addExtension(callback: (context: { tiptap: Tiptap }) => object): void;
        };
        $components: { register(name: string, component: unknown): void };
        $fieldActions: { add(binding: string, action: object): void };
        $events: {
            $on(event: 'publish-container-created', callback: (container: PublishContainer) => void): void;
            $on(event: 'publish-container-destroyed', callback: (container: { name: string }) => void): void;
        };
        $reveal: {
            element(element: Element): void;
        };
        $toast: { info(message: string): void };
    };
}

declare module 'vue' {
    interface ComponentCustomProperties {
        __: typeof __;
    }
}
