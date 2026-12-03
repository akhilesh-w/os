/// <reference types="vite/client" />
// Raw repo sources for the Terminal's ~/site. Kept in its own module so the
// ~400 kB of text is only fetched on a first visit (or `reset`), not every time
// Terminal opens.

export const RAW_SRC = import.meta.glob(['/src/**/*.{ts,tsx,css,svg}', '!**/*.test.*', '!**/__tests__/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export const RAW_ROOT = import.meta.glob(
  [
    '/README.md',
    '/TASKS.md',
    '/LICENSE',
    '/brand.md',
    '/package.json',
    '/tsconfig.json',
    '/tsconfig.node.json',
    '/vite.config.ts',
    '/tailwind.config.js',
    '/postcss.config.js',
    '/index.html',
  ],
  { query: '?raw', import: 'default', eager: true }
) as Record<string, string>;
