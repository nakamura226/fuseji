// Playwright のテストページ用バンドル（test/fixtures/dist/）。拡張の成果物には含まれない
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
await build({
  entryPoints: [join(root, 'test/fixtures/editors.ts')],
  outfile: join(root, 'test/fixtures/dist/fixture.js'),
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  logLevel: 'warning',
})
