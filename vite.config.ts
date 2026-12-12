import statamic from '@statamic/cms/vite-plugin';
import laravel from 'laravel-vite-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig({
    plugins: [
        // Vitest runs Vite in serve mode, which laravel-vite-plugin refuses in CI; tests need neither entry point.
        !process.env.VITEST &&
            laravel({
                // overlay.ts runs in the Live Preview page, outside the CP. It must import
                // nothing at runtime that cp.ts imports too, or it stops being one inlinable file.
                input: ['resources/js/cp.ts', 'resources/js/overlay.ts'],
                publicDirectory: 'resources/dist',
            }),
        statamic(),
    ],
    test: {
        include: ['resources/js/**/*.test.ts'],
    },
    lint: {
        ignorePatterns: ['vendor/**', 'node_modules/**', 'resources/dist/**'],
        options: {
            denyWarnings: true,
            typeAware: true,
        },
    },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        semi: true,
        singleAttributePerLine: false,
        htmlWhitespaceSensitivity: 'css',
        ignorePatterns: ['.github/**', 'composer.json', 'vendor/**', 'resources/dist/**', 'tests/**'],
    },
});
