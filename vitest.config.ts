import { defineConfig } from 'vitest/config';

// Tests live in tests/ (not src/) on purpose: src/lib/vfsSeed.ts globs
// src/**/*.ts into the Terminal's virtual filesystem, and SEED_VERSION is
// derived from that file count — test files under src/ would ship in the
// Terminal chunk and reset every visitor's saved VFS.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // Let ?raw imports of .css return real text (tests/static.test.ts reads index.css).
    css: true,
  },
});
