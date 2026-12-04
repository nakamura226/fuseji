// icons/*.png を生成する（アイコンを変えるときだけ手で実行: node scripts/make-icons.mjs）。
// 図案は site/mark.svg（[ ] の中をペンで塗るマーク）。文字を使わないのでフォントに依存しない。
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons')
mkdirSync(out, { recursive: true })

// 配布ページのロゴマーク（site/mark.svg）と同じ図案にする
const svg = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'site', 'mark.svg'), 'utf8')

const browser = await chromium.launch()
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}`)
  await page.screenshot({ path: join(out, `${size}.png`), omitBackground: true })
  await page.close()
}
await browser.close()
console.log(`icons → ${out}`)
