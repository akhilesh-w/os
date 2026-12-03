import { readdirSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Mirrors the globs in src/lib/vfsSeedData.ts; the Terminal uses the count to
// tell when its stored VFS is stale without downloading the seed.
function countSeedFiles(): number {
  const src = readdirSync('src', { recursive: true, withFileTypes: true }).filter(
    d =>
      d.isFile() &&
      /\.(ts|tsx|css|svg)$/.test(d.name) &&
      !d.name.includes('.test.') &&
      !d.parentPath.split(/[\\/]/).includes('__tests__')
  ).length
  const root = readdirSync('.').filter(f =>
    ['README.md', 'TASKS.md', 'LICENSE', 'brand.md', 'package.json', 'tsconfig.json', 'tsconfig.node.json',
      'vite.config.ts', 'tailwind.config.js', 'postcss.config.js', 'index.html'].includes(f)
  ).length
  return src + root
}

export default defineConfig({
  plugins: [react()],
  define: { __VFS_SEED_COUNT__: JSON.stringify(countSeedFiles()) },
})
