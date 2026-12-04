// 配布ページ（site/）のファビコンの PNG を、site/mark.svg から作る（npm run store:assets で一緒に作られる）。
// SVG のファビコンを読めないブラウザ向けの 32px と、iPhone のホーム画面向けの 180px。
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium, test } from '@playwright/test'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'site')

test('favicon', async () => {
  const svg = readFileSync(join(SITE, 'mark.svg'), 'utf8')
  const browser = await chromium.launch({ channel: 'chromium', headless: true })
  try {
    for (const [size, name] of [[32, 'favicon-32.png'], [180, 'apple-touch-icon.png']] as const) {
      const page = await browser.newPage({ viewport: { width: size, height: size } })
      await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
      await page.screenshot({ path: join(SITE, name), omitBackground: true })
      await page.close()
    }
  } finally {
    await browser.close()
  }
})
