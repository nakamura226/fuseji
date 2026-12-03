// 拡張を dist/ にビルドする。dist/ をそのまま「パッケージ化されていない拡張機能を読み込む」で読める。
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

await build({
  entryPoints: {
    content: join(root, 'src/content/index.ts'),
    options: join(root, 'src/options/options.ts'),
  },
  outdir: dist,
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  charset: 'utf8',
  // ストアの審査やユーザーが中身を確かめやすいよう、圧縮しない
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
})

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
manifest.version = pkg.version
writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
cpSync(join(root, 'src/options/options.html'), join(dist, 'options.html'))
cpSync(join(root, 'src/options/options.css'), join(dist, 'options.css'))
cpSync(join(root, 'icons'), join(dist, 'icons'), { recursive: true })

console.log(`built ${manifest.name} ${manifest.version} → ${dist}`)
