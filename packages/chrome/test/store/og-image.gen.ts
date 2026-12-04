// 配布ページ（site/）の OG 画像 site/og.png を作る（1200×630。npm run store:assets で一緒に作られる）。
// SNS などでページのリンクを共有したときに出る画像。ページのファーストビューと同じ暗いパネルに、
// ロゴ（site/mark.svg）と見出し、元の値 → 伏せ字のラベルに変わった貼り付け欄を並べる。値はすべてダミー。
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium, test } from '@playwright/test'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'site')
const OUT = join(SITE, 'og.png')

const FONT = `"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif`
const MONO = `ui-monospace, "SF Mono", "SFMono-Regular", Menlo, Consolas, monospace`

/** 貼り付け欄の行。[元の値, ラベル] の前後の文と組み合わせる */
const LINES: [string, string, string, string][] = [
  ['', '山田', '[氏名_1]', ' 様'],
  ['電話 ', '090-1234-5678', '[電話番号_1]', ''],
  ['住所 ', '東京都千代田区千代田1-1', '[住所_1]', ''],
  ['返信先 ', 'taro@acme.co.jp', '[メール_1]', ''],
]

const PUZZLE = `<svg width="18" height="18" viewBox="0 0 24 24"><path fill="#2f81f7" d="M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4c-1.1 0-2 .9-2 2v3.8h1.5a2.7 2.7 0 0 1 0 5.4H2V20c0 1.1.9 2 2 2h3.8v-1.5a2.7 2.7 0 0 1 5.4 0V22H17c1.1 0 2-.9 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z"/></svg>`

test('og image', async () => {
  const mark = readFileSync(join(SITE, 'mark.svg'), 'utf8').replace('<svg ', '<svg class="mark" ')
  const rows = LINES.map(
    ([pre, raw, lab, post]) =>
      `<div class="row">${pre}<span class="raw">${raw}</span><span class="arrow">→</span><span class="lab">${lab}</span>${post}</div>`,
  ).join('')
  const browser = await chromium.launch({ channel: 'chromium', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      * { box-sizing: border-box }
      body { margin: 0; width: 1200px; height: 630px; overflow: hidden; font-family: ${FONT}; color: #e6edf3;
        background: #0d1117;
        background-image:
          radial-gradient(circle at 78% 120%, transparent 0 300px, rgba(47,129,247,.16) 301px, transparent 303px, transparent 420px, rgba(47,129,247,.1) 421px, transparent 423px),
          radial-gradient(ellipse 70% 60% at 20% 0%, rgba(47,129,247,.2), transparent 70%);
        display: grid; grid-template-columns: 1fr 480px; align-items: center; gap: 40px; padding: 0 64px }
      .logo { display: flex; align-items: center; gap: 16px }
      .mark { width: 56px; height: 56px }
      .wordmark { display: inline-flex; align-items: center; font: 700 40px/1 ${MONO}; letter-spacing: -.03em; color: #fff }
      .wordmark i { display: inline-block; width: .5em; height: .95em; margin-left: .1em; background: #2f81f7 }
      .note { display: inline-flex; align-items: center; gap: 10px; margin-top: 34px; font-size: 19px; color: #fff; font-weight: 700;
        border: 1px solid rgba(255,255,255,.16); border-radius: 999px; padding: 7px 20px 7px 15px; background: rgba(255,255,255,.04) }
      h1 { margin: 22px 0 0; font-size: 50px; white-space: nowrap; line-height: 1.28; font-weight: 800; letter-spacing: .01em; color: #fff }
      .sub { margin: 22px 0 0; font-size: 20px; color: #9fb0c4; line-height: 1.6 }
      .card { background: #18212d; border: 1px solid rgba(255,255,255,.1); border-radius: 20px; box-shadow: 0 30px 80px rgba(0,0,0,.5); overflow: hidden }
      .bar { display: flex; align-items: center; gap: 7px; padding: 14px 18px; border-bottom: 1px solid rgba(255,255,255,.07); font-size: 15px; color: #7f8ea0 }
      .bar span { width: 11px; height: 11px; border-radius: 50%; background: #2d3846 }
      .bar b { font-weight: 500; margin-left: 8px }
      .body { padding: 14px 24px 18px }
      .row { font-size: 19px; line-height: 1.5; color: #d5dde7; padding: 12px 0; white-space: nowrap }
      .row + .row { border-top: 1px solid rgba(255,255,255,.06) }
      .raw { color: #8d99a8; text-decoration: line-through; text-decoration-color: #e5484d; text-decoration-thickness: 2px;
        background: rgba(229,72,77,.12); border-radius: 4px; padding: 0 3px }
      .arrow { color: #2f81f7; margin: 0 9px; font-size: 17px }
      .lab { font: 700 17px ${MONO}; color: #fff; background: #1f6feb; border-radius: 5px; padding: 2px 8px }
      .dummy { text-align: right; font-size: 13px; color: #6b7a8c; margin-top: 10px }
    </style>
    <div>
      <div class="logo">${mark}<span class="wordmark">fuseji<i></i></span></div>
      <div class="note">${PUZZLE}Google Chrome 用の拡張機能</div>
      <h1>その個人情報、<br>AI に貼る前に伏せる。</h1>
      <p class="sub">claude.ai・chatgpt.com・gemini.google.com<br>検出はブラウザの中だけ。どこにも送りません</p>
    </div>
    <div>
      <div class="card"><div class="bar"><span></span><span></span><span></span><b>伏せ字にして貼り付け</b></div><div class="body">${rows}</div></div>
      <div class="dummy">値はすべてダミーです</div>
    </div>`)
    await page.screenshot({ path: OUT })
  } finally {
    await browser.close()
  }
})
