// docs/install-chrome.md の図を docs/images/ に作る（npm run store:assets で一緒に作られる）。
// Chromium の chrome://extensions を日本語表示で撮り、操作する場所に赤枠を付ける。
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type Page, chromium, test } from '@playwright/test'

import { DIST } from '../helpers'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'docs', 'images')

async function open(withExtension: boolean) {
  const args = ['--lang=ja']
  if (withExtension) args.push(`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`)
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    locale: 'ja-JP',
    viewport: { width: 1200, height: 460 },
    deviceScaleFactor: 2,
    args,
  })
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  await page.goto('chrome://extensions')
  await page.locator('#devMode').click()
  await page.locator('#loadUnpacked').waitFor()
  // ツールバーが下りてくるアニメーションを待つ
  await page.waitForTimeout(1200)
  return { ctx, page }
}

/** 赤枠を付ける */
async function mark(page: Page, selector: string): Promise<void> {
  await page.locator(selector).first().evaluate(el => {
    ;(el as HTMLElement).style.outline = '4px solid #e5484d'
    ;(el as HTMLElement).style.outlineOffset = '4px'
    ;(el as HTMLElement).style.borderRadius = '8px'
  })
}

test('install images', async () => {
  mkdirSync(OUT, { recursive: true })

  // 1. デベロッパー モードをオンにし、「パッケージ化されていない拡張機能を読み込む」を押す
  {
    const { ctx, page } = await open(false)
    await mark(page, '#devMode')
    await mark(page, '#loadUnpacked')
    await page.mouse.move(0, 0)
    await page.screenshot({ path: join(OUT, 'install-1-load-unpacked.png'), clip: { x: 0, y: 0, width: 1200, height: 150 } })
    await ctx.close()
  }

  // 2. 読み込んだ後：fuseji のカード（オン・オフと再読み込みボタン）
  {
    const { ctx, page } = await open(true)
    await mark(page, 'extensions-item')
    await page.mouse.move(0, 0)
    const box = (await page.locator('extensions-item').first().boundingBox())!
    await page.screenshot({
      path: join(OUT, 'install-2-loaded.png'),
      clip: { x: box.x - 24, y: box.y - 56, width: box.width + 48, height: box.height + 80 },
    })
    await ctx.close()
  }
})
