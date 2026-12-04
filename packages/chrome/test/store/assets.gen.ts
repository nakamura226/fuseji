// Chrome ウェブストア用の画像を store/assets/ に作る。
// - screenshot-*.png：1280×800（上に説明の帯、下に拡張を読み込んだ Chromium の画面）
// - promo-small.png：440×280 のプロモーション タイル
// 画面は架空の汎用チャット画面で、実在のサービスの見た目は使わない。値はすべてダミー。
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type Page, chromium, test } from '@playwright/test'

import { DIST, Dialog, extensionId } from '../helpers'
import { CHAT, FONT, SAMPLE } from './scene'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'store', 'assets')
const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'site')
const MONO = `ui-monospace, "SF Mono", "SFMono-Regular", Menlo, Consolas, monospace`
const W = 1280
const BAND = 120
const H = 800 - BAND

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

  // プロモーション タイル 440×280。配布ページ・OG 画像と同じ暗い地に、ロゴ（site/mark.svg）と等幅の文字
  const mark = readFileSync(join(SITE, 'mark.svg'), 'utf8').replace('<svg ', '<svg class="mark" ')
  const tile = await ctx.newPage()
  await tile.setViewportSize({ width: 440, height: 280 })
  await tile.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; width: 440px; height: 280px; overflow: hidden; color: #fff; font-family: ${FONT};
      background: #0d1117; background-image: radial-gradient(ellipse 80% 70% at 15% 0%, rgba(47,129,247,.24), transparent 70%);
      display: flex; flex-direction: column; justify-content: center; padding: 0 36px; box-sizing: border-box }
    .logo { display: flex; align-items: center; gap: 14px } .mark { width: 60px; height: 60px }
    .wordmark { display: inline-flex; align-items: center; font: 700 40px/1 ${MONO}; letter-spacing: -.03em }
    .wordmark i { display: inline-block; width: .5em; height: .95em; margin-left: .1em; background: #2f81f7 }
    p { margin: 22px 0 0; font-size: 20px; font-weight: 800; line-height: 1.5 }
    .lab { font: 700 15px ${MONO}; background: #1f6feb; border-radius: 5px; padding: 2px 7px; vertical-align: 2px; margin-left: 4px }
  </style>
  <div class="logo">${mark}<span class="wordmark">fuseji<i></i></span></div>
  <p>AI チャットへの個人情報の<br>うっかり貼り付けを防ぐ<span class="lab">[伏せ字]</span></p>`)
  await tile.screenshot({ path: join(OUT, 'promo-small.png') })

  await ctx.close()
})
