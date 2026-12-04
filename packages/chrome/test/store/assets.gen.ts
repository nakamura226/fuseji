// Chrome ウェブストア用の画像を store/assets/ に作る。
// - screenshot-*.png：1280×800（上に説明の帯、下に拡張を読み込んだ Chromium の画面）
// - promo-small.png：440×280 のプロモーション タイル
// 画面は架空の汎用チャット画面で、実在のサービスの見た目は使わない。値はすべてダミー。
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type Page, chromium, test } from '@playwright/test'

import { DIST, Dialog, extensionId } from '../helpers'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'store', 'assets')
const W = 1280
const BAND = 120
const H = 800 - BAND

const FONT = `"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif`

/** 架空のチャット画面。入力欄は textarea（#ta） */
const CHAT = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box } body { margin: 0; height: 100vh; display: flex; font: 15px/1.7 ${FONT}; color: #1f2328; background: #fafaf8 }
  nav { width: 220px; background: #f0efeb; border-right: 1px solid #e2e0da; padding: 20px 14px }
  nav b { display: block; font-size: 15px; margin-bottom: 18px } nav div { padding: 7px 10px; border-radius: 6px; color: #555; font-size: 13px }
  nav div.on { background: #e4e2dc; color: #222 }
  main { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 28px 40px }
  .log { width: 100%; max-width: 760px; flex: 1 }
  .msg { background: #fff; border: 1px solid #e6e4de; border-radius: 12px; padding: 12px 16px; margin-bottom: 14px; color: #444 }
  .msg.me { background: #eef1f6; margin-left: 120px }
  .box { width: 100%; max-width: 760px; background: #fff; border: 1px solid #d9d6cf; border-radius: 16px; padding: 14px 16px; box-shadow: 0 2px 8px rgba(0,0,0,.05) }
  textarea { width: 100%; border: 0; outline: 0; resize: none; font: inherit; color: #1f2328; background: transparent }
  .send { display: flex; justify-content: flex-end } .send span { width: 32px; height: 32px; border-radius: 8px; background: #2f6fde }
</style>
<nav><b>AI チャット</b><div class="on">顧客対応メールの添削</div><div>議事録の要約</div><div>ログの調査</div></nav>
<main><div class="log">
  <div class="msg me">これから貼る文面を、丁寧な言い回しに直してください。</div>
  <div class="msg">承知しました。文面を貼り付けてください。</div>
</div>
<div class="box"><textarea id="ta" rows="7" placeholder="メッセージを入力"></textarea><div class="send"><span></span></div></div></main>`

const SAMPLE = [
  '以下の顧客対応メールを丁寧に直してください。',
  '',
  '山田様',
  'ご登録の電話番号 090-1234-5678 宛にご連絡しましたが、つながりませんでした。',
  'お届け先：東京都千代田区千代田1-1',
  '返信先 support@acme.co.jp',
  '個人番号 1234-5678-9018',
].join('\n')

const CSV = [
  'id,name,tel,email',
  ...Array.from({ length: 1000 }, (_, i) => `${i},担当：佐藤,090-1234-${1000 + i},user${i}@acme.co.jp`),
].join('\n')

/** 上に説明の帯を付けて 1280×800 に合成する */
async function compose(page: Page, shot: Buffer, title: string, sub: string, file: string): Promise<void> {
  const src = `data:image/png;base64,${shot.toString('base64')}`
  await page.setViewportSize({ width: W, height: 800 })
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; width: ${W}px; height: 800px; overflow: hidden; font-family: ${FONT}; background: #1f6feb }
    header { height: ${BAND}px; display: flex; flex-direction: column; justify-content: center; padding: 0 48px; color: #fff }
    h1 { margin: 0; font-size: 34px; font-weight: 800; letter-spacing: .01em } p { margin: 6px 0 0; font-size: 18px; opacity: .9 }
    img { display: block; width: ${W}px; height: ${H}px }
  </style><header><h1>${title}</h1><p>${sub}</p></header><img src="${src}">`)
  await page.screenshot({ path: join(OUT, file) })
}

test('store assets', async () => {
  mkdirSync(OUT, { recursive: true })
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: W, height: H },
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  })
  // 外部には接続しない：content script が動く URL を架空の画面で応答する
  await ctx.route(/^https?:\/\//, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: CHAT }))
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://claude.ai' })
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  const composer = await ctx.newPage()

  const open = async () => {
    await page.goto('https://claude.ai/')
    await page.bringToFront()
  }
  const pasteText = async (text: string) => {
    await page.evaluate(t => navigator.clipboard.writeText(t), text)
    await page.focus('#ta')
    await page.keyboard.press('ControlOrMeta+V')
    return Dialog.wait(page)
  }
  const tidy = async (d: Dialog) => {
    await (d as any).call(
      'function () { this.querySelector(".body").scrollTop = 0; this.querySelector("button.primary").focus() }',
    )
    await page.mouse.move(0, 0)
  }

  // 1. 確認ダイアログ
  await open()
  let d = await pasteText(SAMPLE)
  await tidy(d)
  await compose(composer, await page.screenshot(), '貼り付ける前に、個人情報を検出して確認', 'マイナンバー・電話番号・住所・API キーなどを見つけると、送る前に止めて知らせます', 'screenshot-1-dialog.png')
  await composer.close().catch(() => {})

  // 2. 伏せ字にして貼り付けた結果
  const composer2 = await ctx.newPage()
  await page.bringToFront()
  await page.keyboard.press('Enter')
  await page.waitForSelector('fuseji-dialog', { state: 'detached' })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await compose(composer2, await page.screenshot(), '伏せ字にして、元の位置に貼り付け', '[電話番号_1] のような連番ラベルに置き換え。同じ値には同じ番号を振るので文脈は伝わります', 'screenshot-2-masked.png')
  await composer2.close()

  // 3. 大量の検出
  const composer3 = await ctx.newPage()
  await open()
  d = await pasteText(CSV)
  await d.keepKind('email')
  await tidy(d)
  await compose(composer3, await page.screenshot(), 'CSV やログも、種類ごとにまとめて一括で', 'Enter 1 回ですべて伏せ字に。残したい種類・項目だけ選んで外せます', 'screenshot-3-many.png')
  await page.keyboard.press('Escape')
  await composer3.close()

  // 4. 設定画面
  const composer4 = await ctx.newPage()
  const options = await ctx.newPage()
  await options.setViewportSize({ width: W, height: H })
  await options.goto(`chrome-extension://${extensionId(DIST)}/options.html`)
  await options.fill('#allow', 'taro.yamada@acme.co.jp\n@acme.co.jp\n03-1234-5678')
  await options.locator('#allow').blur()
  await options.waitForTimeout(300)
  await options.evaluate(() => window.scrollTo(0, 0))
  await compose(composer4, await options.screenshot(), '外部送信なし。設定もこの端末の中だけ', '有効にするサイト・検出する種類・許可リストを自由に設定。要求する権限は設定の保存だけです', 'screenshot-4-options.png')
  await composer4.close()

  // プロモーション タイル 440×280
  const tile = await ctx.newPage()
  await tile.setViewportSize({ width: 440, height: 280 })
  await tile.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; width: 440px; height: 280px; overflow: hidden; background: #1f6feb; color: #fff; font-family: ${FONT};
      display: flex; flex-direction: column; justify-content: center; padding: 0 36px; box-sizing: border-box }
    .row { display: flex; align-items: center; gap: 16px } h1 { margin: 0; font-size: 40px; font-weight: 800 }
    small { font-size: 18px; opacity: .85; margin-left: 4px }
    p { margin: 18px 0 0; font-size: 19px; font-weight: 700; line-height: 1.5 }
    .bar { display: inline-block; width: 64px; height: 18px; background: #0d1117; border-radius: 3px; vertical-align: -2px }
  </style>
  <div class="row"><svg width="72" height="72" viewBox="0 0 128 128"><rect x="4" y="4" width="120" height="120" rx="26" fill="#fff"/>
    <rect x="26" y="34" width="76" height="10" rx="5" fill="#1f6feb"/><rect x="26" y="59" width="22" height="10" rx="5" fill="#1f6feb"/>
    <rect x="54" y="54" width="48" height="20" rx="4" fill="#0d1117"/><rect x="26" y="84" width="56" height="10" rx="5" fill="#1f6feb"/></svg>
    <h1>fuseji<small>伏せ字</small></h1></div>
  <p>AI チャットへの個人情報の<br>うっかり貼り付けを防ぐ <span class="bar"></span></p>`)
  await tile.screenshot({ path: join(OUT, 'promo-small.png') })

  await ctx.close()
})
