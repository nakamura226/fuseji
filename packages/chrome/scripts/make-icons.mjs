// icons/*.png を生成する（アイコンを変えるときだけ手で実行: node scripts/make-icons.mjs）。
// 伏せ字（黒塗り）を表す図案。文字を使わないのでフォントに依存しない。
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons')
mkdirSync(out, { recursive: true })

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect x="4" y="4" width="120" height="120" rx="26" fill="#1f6feb"/>
  <rect x="26" y="34" width="76" height="10" rx="5" fill="#ffffff"/>
  <rect x="26" y="59" width="22" height="10" rx="5" fill="#ffffff"/>
  <rect x="54" y="54" width="48" height="20" rx="4" fill="#0d1117"/>
  <rect x="26" y="84" width="56" height="10" rx="5" fill="#ffffff"/>
</svg>`

const browser = await chromium.launch()
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}`)
  await page.screenshot({ path: join(out, `${size}.png`), omitBackground: true })
  await page.close()
}
await browser.close()
console.log(`icons → ${out}`)
