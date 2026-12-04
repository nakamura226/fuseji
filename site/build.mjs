// 配布ページ（GitHub Pages）を _site/ に組み立てる：node site/build.mjs
// - site/ のページに、拡張の版を入れる（packages/chrome/package.json の version）
// - 画像は元の場所（store/assets・docs/images・icons）から写す。npm run store:assets で作り直したものがそのまま載る
// - ファーストビューの動画 demo.mp4 と demo-poster.png も npm run store:assets で作る（test/store/demo-video.gen.ts）
// - ページが外部のものを読み込んでいないこと、参照している画像がそろっていることを確かめる
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = join(ROOT, 'site')
const OUT = join(ROOT, '_site')
const CHROME = join(ROOT, 'packages', 'chrome')

const { version } = JSON.parse(readFileSync(join(CHROME, 'package.json'), 'utf8'))

/** 出力先 ← 元のファイル */
const FILES = {
  'style.css': join(SITE, 'style.css'),
  'og.png': join(SITE, 'og.png'),
  'demo.mp4': join(SITE, 'demo.mp4'),
  'demo-poster.png': join(SITE, 'demo-poster.png'),
  'mark.svg': join(SITE, 'mark.svg'),
  'favicon-32.png': join(SITE, 'favicon-32.png'),
  'apple-touch-icon.png': join(SITE, 'apple-touch-icon.png'),
  'images/screenshot-1-dialog.png': join(CHROME, 'store', 'assets', 'screenshot-1-dialog.png'),
  'images/screenshot-2-masked.png': join(CHROME, 'store', 'assets', 'screenshot-2-masked.png'),
  'images/screenshot-3-many.png': join(CHROME, 'store', 'assets', 'screenshot-3-many.png'),
  'images/screenshot-4-options.png': join(CHROME, 'store', 'assets', 'screenshot-4-options.png'),
  'images/install-1-load-unpacked.png': join(ROOT, 'docs', 'images', 'install-1-load-unpacked.png'),
  'images/install-2-loaded.png': join(ROOT, 'docs', 'images', 'install-2-loaded.png'),
}

const errors = []

const html = readFileSync(join(SITE, 'index.html'), 'utf8').replaceAll('{{version}}', version)
if (/\{\{\w+\}\}/.test(html)) errors.push('index.html に置き換えていない {{…}} が残っています')

const css = readFileSync(FILES['style.css'], 'utf8')

// 外部のものを読み込まない（リンク <a href> と canonical・OGP の URL は読み込みではないので対象外）
const external = [
  [/<script\b/i, 'script 要素'],
  [/\b(?:src|srcset|poster|data)\s*=\s*["']?\s*(?:https?:)?\/\//i, '外部の src'],
  [/<link\b(?![^>]*\brel=["']?canonical)[^>]*\bhref\s*=\s*["']?\s*(?:https?:)?\/\//i, '外部の link'],
  [/<iframe\b|<object\b|<embed\b|<form\b/i, '埋め込み・フォーム'],
]
for (const [re, what] of external) if (re.test(html)) errors.push(`index.html に ${what} があります`)
if (/@import|url\(\s*["']?\s*(?:https?:)?\/\//i.test(css)) errors.push('style.css が外部のものを読み込んでいます')

// ページが参照するローカルのファイルが、すべて FILES にあること
for (const m of `${html}`.matchAll(/\b(?:src|href|poster)="([^"#:]+)"/g)) {
  const ref = m[1]
  if (ref === './' || ref.endsWith('/')) continue
  if (!(ref in FILES)) errors.push(`index.html が参照する ${ref} を写していません（build.mjs の FILES に足す）`)
}
for (const [to, from] of Object.entries(FILES)) {
  if (!existsSync(from)) errors.push(`${to} の元 ${from} がありません（npm run store:assets で作る）`)
}

if (errors.length) {
  for (const e of errors) console.error(`NG: ${e}`)
  process.exit(1)
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(join(OUT, 'images'), { recursive: true })
writeFileSync(join(OUT, 'index.html'), html)
for (const [to, from] of Object.entries(FILES)) copyFileSync(from, join(OUT, to))

console.log(`built page (Chrome 拡張 ${version}) → ${OUT}`)
