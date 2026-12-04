// 配布ページ（site/）のファーストビューの動画 site/demo.mp4 と、その最初の画面 site/demo-poster.png を作る
// （npm run store:assets で一緒に作られる。ffmpeg が要る）。
// 拡張を読み込んだ Chromium で 3 つの場面を撮り、ffmpeg でクロスフェードしてつなぐ：
//   1. コピーした元の文（ダミー）  2. 貼り付けると出る確認ダイアログ  3. 伏せ字にして貼り付けた結果
// 録画ではなく静止画をつなぐので、文字がにじまず、毎回同じ動画になる。
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium, test } from '@playwright/test'

import { DIST, Dialog } from '../helpers'
import { CHAT, FONT, SAMPLE } from './scene'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'site')

/** 場面の長さ（秒）。切り替えは FADE 秒かけて重ねる */
const HOLD = [2.6, 3.4, 3.4]
const FADE = 0.45

/** 場面 1 で、ページの上に浮かべる「コピーした文」のカード */
function clipboardCard(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<div id="clip" style="position:fixed;right:56px;top:96px;width:460px;background:#fff;border:1px solid #d9d6cf;border-radius:14px;
    box-shadow:0 18px 48px rgba(0,0,0,.16);font:14px/1.75 ${FONT};color:#1f2328;overflow:hidden;z-index:5">
    <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 16px;background:#f3f2ee;border-bottom:1px solid #e6e4de;font-size:13px;color:#555">
      <b style="font-weight:700">コピーした文</b>
      <span style="font:600 12px ui-monospace,Menlo,monospace;border:1px solid #c9c6bf;border-bottom-width:3px;border-radius:6px;padding:1px 8px;background:#fff">⌘V で貼り付け</span>
    </div>
    <pre style="margin:0;padding:14px 16px;white-space:pre-wrap;font:inherit">${esc}</pre></div>`
}

test('demo video', async () => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
  } catch {
    throw new Error('ffmpeg が見つかりません（Mac は brew install ffmpeg）')
  }
  const tmp = mkdtempSync(join(tmpdir(), 'fuseji-demo-'))
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1.5,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  })
  try {
    // 外部には接続しない：content script が動く URL を架空の画面で応答する
    await ctx.route(/^https?:\/\//, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: CHAT }))
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://claude.ai' })
    const page = ctx.pages()[0] ?? (await ctx.newPage())
    await page.goto('https://claude.ai/')
    await page.mouse.move(0, 0)

    // 1. コピーした元の文
    await page.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), clipboardCard(SAMPLE))
    await page.screenshot({ path: join(tmp, '1.png') })
    await page.evaluate(() => document.getElementById('clip')?.remove())

    // 2. 貼り付けると出る確認ダイアログ
    await page.evaluate(t => navigator.clipboard.writeText(t), SAMPLE)
    await page.focus('#ta')
    await page.keyboard.press('ControlOrMeta+V')
    const d = await Dialog.wait(page)
    await (d as any).call('function () { this.querySelector(".body").scrollTop = 0; this.querySelector("button.primary").focus() }')
    await page.screenshot({ path: join(tmp, '2.png') })

    // 3. 伏せ字にして貼り付けた結果
    await page.keyboard.press('Enter')
    await page.waitForSelector('fuseji-dialog', { state: 'detached' })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: join(tmp, '3.png') })

    // つなぐ：場面 i の終わりの FADE 秒を、次の場面と重ねる
    const inputs = HOLD.flatMap((t, i) => ['-loop', '1', '-t', String(t + FADE), '-i', join(tmp, `${i + 1}.png`)])
    const off1 = HOLD[0]
    const off2 = HOLD[0] + HOLD[1]
    const filter =
      `[0][1]xfade=transition=fade:duration=${FADE}:offset=${off1}[a];` +
      `[a][2]xfade=transition=fade:duration=${FADE}:offset=${off2},scale=1920:-2,format=yuv420p[v]`
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error', ...inputs,
      '-filter_complex', filter, '-map', '[v]', '-r', '30',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-tune', 'stillimage',
      '-movflags', '+faststart', '-an', join(SITE, 'demo.mp4'),
    ])
    copyFileSync(join(tmp, '1.png'), join(SITE, 'demo-poster.png'))
  } finally {
    await ctx.close()
    rmSync(tmp, { recursive: true, force: true })
  }
})
