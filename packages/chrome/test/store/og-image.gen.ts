// 配布ページ（site/）の OG 画像 site/og.png を作る（1200×630。npm run store:assets で一緒に作られる）。
// SNS などでページのリンクを共有したときに出る画像。値はすべてダミー。
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium, test } from '@playwright/test'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'site', 'og.png')

const FONT = `"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif`
const MONO = `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`

/** 貼り付ける前 → 伏せ字にした後 */
const ROWS: [string, string][] = [
  ['090-1234-5678', '[電話番号_1]'],
  ['taro@acme.co.jp', '[メール_1]'],
  ['東京都千代田区千代田1-1', '[住所_1]'],
  ['1234-5678-9018', '[マイナンバー_1]'],
]

test('og image', async () => {
  const browser = await chromium.launch({ channel: 'chromium', headless: true })
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  const rows = ROWS.map(
    ([from, to]) => `<div class="row"><span class="from">${from}</span><span class="arrow">→</span><span class="to">${to}</span></div>`,
  ).join('')
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    * { box-sizing: border-box }
    body { margin: 0; width: 1200px; height: 630px; overflow: hidden; font-family: ${FONT}; color: #fff;
      background: #1f6feb; display: grid; grid-template-columns: 1fr 580px; align-items: center; gap: 36px; padding: 0 56px }
    .name { display: flex; align-items: center; gap: 22px }
    h1 { margin: 0; font-size: 72px; font-weight: 800; letter-spacing: .01em; line-height: 1 }
    h1 small { display: block; white-space: nowrap; font-size: 26px; font-weight: 700; opacity: .85; margin-top: 10px }
    p { margin: 36px 0 0; font-size: 34px; font-weight: 800; line-height: 1.45 }
    .meta { margin-top: 26px; font-size: 21px; opacity: .9; line-height: 1.6 }
    .card { background: #fff; color: #1f2328; border-radius: 20px; padding: 26px 28px; box-shadow: 0 18px 40px rgba(0,0,0,.22) }
    .card .tag { display: inline-block; font: 700 15px ${MONO}; background: #0d1117; color: #fff; border-radius: 6px; padding: 2px 10px; margin-bottom: 14px }
    .row { display: grid; grid-template-columns: 1fr 22px 196px; align-items: center; gap: 10px; padding: 12px 0; border-top: 1px solid #ebe9e4; font: 600 21px ${MONO} }
    .from { color: #8a929b; text-decoration: line-through; text-decoration-thickness: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
    .arrow { color: #1f6feb }
    .to { justify-self: start; background: #0d1117; color: #fff; border-radius: 6px; padding: 2px 10px; white-space: nowrap }
  </style>
  <div>
    <div class="name"><svg width="100" height="100" viewBox="0 0 128 128"><rect x="4" y="4" width="120" height="120" rx="26" fill="#fff"/>
      <rect x="26" y="34" width="76" height="10" rx="5" fill="#1f6feb"/><rect x="26" y="59" width="22" height="10" rx="5" fill="#1f6feb"/>
      <rect x="54" y="54" width="48" height="20" rx="4" fill="#0d1117"/><rect x="26" y="84" width="56" height="10" rx="5" fill="#1f6feb"/></svg>
      <h1>fuseji<small>伏せ字・Chrome 拡張</small></h1></div>
    <p>AI チャットへの個人情報の<br>うっかり貼り付けを防ぐ</p>
    <div class="meta">claude.ai・chatgpt.com・gemini.google.com<br>検出はブラウザの中だけ。外部送信なし</div>
  </div>
  <div class="card"><span class="tag">貼り付ける前に確認</span>${rows}</div>`)
  await page.screenshot({ path: OUT })
  await browser.close()
})
