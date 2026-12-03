import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type BrowserContext, type CDPSession, type Page, test as base, chromium } from '@playwright/test'

const here = dirname(fileURLToPath(import.meta.url))
export const DIST = realpathSync(join(here, '..', 'dist'))
const PAGE_HTML = readFileSync(join(here, 'fixtures/page.html'), 'utf8')
const FIXTURE_JS = readFileSync(join(here, 'fixtures/dist/fixture.js'), 'utf8')

/** パッケージ化されていない拡張機能の ID は、フォルダの絶対パスの SHA-256 から決まる */
export function extensionId(path: string): string {
  const hex = createHash('sha256').update(path).digest('hex').slice(0, 32)
  return [...hex].map(c => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('')
}

/**
 * 拡張としてではなく、dist/content.js をページに直接読み込むハーネス（https://harness.test/）。
 * ページ側から content script の中を壊せるので、想定外のエラーの経路を試せる。
 * chrome.storage は空の設定を返すスタブにする。
 */
function harness(pathname: string): { contentType: string; body: string; status?: number } {
  if (pathname === '/content.js') {
    return { contentType: 'text/javascript', body: readFileSync(join(DIST, 'content.js'), 'utf8') }
  }
  return {
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><meta charset="utf-8"><textarea id="ta"></textarea>
<script>
  window.chrome = { storage: { sync: { get: async () => ({}) }, onChanged: { addListener() {} } } }
  // 「BOOM」を含む貼り付けでは clipboardData の読み取りが失敗する
  const getData = DataTransfer.prototype.getData
  DataTransfer.prototype.getData = function (type) {
    const v = getData.call(this, 'text/plain')
    if (v.includes('BOOM')) throw new Error('broken clipboard')
    return getData.call(this, type)
  }
  window.__pmText = () => ''
</script>
<script src="/content.js"></script>`,
  }
}

type Fixtures = { context: BrowserContext; page: Page; extId: string }

/**
 * 拡張を読み込んだ Chromium。実サイトには一切つながず、claude.ai などへのリクエストは
 * すべてテストページで応答する（content script は manifest の matches どおりに注入される）。
 */
export const test = base.extend<Fixtures>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    })
    // 外部へは一切つながない：3 サイトはテストページで応答し、それ以外の http(s) は遮断する。
    // chrome-extension:// （設定画面）は対象外
    await context.route(/^https?:\/\//, route => {
      const url = new URL(route.request().url())
      if (url.hostname === 'harness.test') return route.fulfill(harness(url.pathname))
      if (!['claude.ai', 'chatgpt.com', 'gemini.google.com'].includes(url.hostname)) return route.abort()
      if (url.pathname === '/__fuseji_fixture__.js') {
        return route.fulfill({ contentType: 'text/javascript', body: FIXTURE_JS })
      }
      if (url.pathname === '/' || url.pathname.startsWith('/chat')) {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: PAGE_HTML })
      }
      return route.fulfill({ status: 404, body: '' })
    })
    await use(context)
    await context.close()
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage())
    await use(page)
  },
  extId: async ({}, use) => {
    await use(extensionId(DIST))
  },
})

export { expect } from '@playwright/test'

export async function open(page: Page, origin = 'https://claude.ai'): Promise<void> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  await page.goto(`${origin}/`)
  await page.waitForFunction(() => '__pmText' in window)
}

/** 本物のクリップボードに入れて Ctrl+V で貼る（ユーザー操作と同じ isTrusted な paste） */
export async function paste(page: Page, selector: string, text: string): Promise<void> {
  await page.evaluate(t => navigator.clipboard.writeText(t), text)
  await page.focus(selector)
  await page.keyboard.press('ControlOrMeta+V')
}

/** closed Shadow DOM のダイアログを CDP で覗く */
export class Dialog {
  private constructor(
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private readonly objectId: string,
  ) {}

  static async wait(page: Page): Promise<Dialog> {
    await page.waitForSelector('fuseji-dialog', { state: 'attached' })
    const cdp = await page.context().newCDPSession(page)
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
    type Node = { nodeName: string; children?: Node[]; shadowRoots?: Node[]; backendNodeId: number }
    const find = (n: Node): Node | undefined => {
      if (n.nodeName === 'FUSEJI-DIALOG') return n.shadowRoots?.[0]
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) {
        const r = find(c)
        if (r) return r
      }
      return undefined
    }
    const shadow = find(root as Node)
    if (!shadow) throw new Error('dialog shadow root not found')
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: shadow.backendNodeId })
    return new Dialog(page, cdp, object.objectId!)
  }

  private async call<T>(fn: string, ...args: unknown[]): Promise<T> {
    const r = await this.cdp.send('Runtime.callFunctionOn', {
      objectId: this.objectId,
      functionDeclaration: fn,
      arguments: args.map(value => ({ value })),
      returnByValue: true,
    })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
    return r.result.value as T
  }

  text(): Promise<string> {
    return this.call<string>('function () { return this.querySelector(".panel").innerText }')
  }

  activeButton(): Promise<string | null> {
    return this.call('function () { const a = this.activeElement; return a && a.dataset ? a.dataset.id ?? null : null }')
  }

  private async clickAt(selector: string): Promise<void> {
    const box = await this.call<{ x: number; y: number }>(
      `function (sel) { const e = this.querySelector(sel); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }`,
      selector,
    )
    await this.page.mouse.click(box.x, box.y)
  }

  /** ボタンを本物のマウス操作で押す */
  click(id: 'mask' | 'plain' | 'cancel' | 'copy' | 'close'): Promise<void> {
    return this.clickAt(`button[data-id="${id}"]`)
  }

  /** 「この種類はすべて伏せない」にチェックを入れる */
  keepKind(kind: string): Promise<void> {
    return this.clickAt(`section[data-kind="${kind}"] .kind-keep input`)
  }

  /** 種類の「ほか N 件を表示」を押す */
  more(kind: string): Promise<void> {
    return this.clickAt(`section[data-kind="${kind}"] button.more`)
  }

  /** シャドウルート内で selector に合う要素の数 */
  count(selector: string): Promise<number> {
    return this.call<number>('function (sel) { return this.querySelectorAll(sel).length }', selector)
  }

  /** 種類のチェックボックスの状態 */
  kindState(kind: string): Promise<'checked' | 'mixed' | 'unchecked'> {
    return this.call(
      `function (kind) { const cb = this.querySelector('section[data-kind="' + kind + '"] .kind-keep input'); return cb.indeterminate ? 'mixed' : cb.checked ? 'checked' : 'unchecked' }`,
      kind,
    )
  }

  /** 「この項目は伏せない」にチェックを入れる */
  keep(label: string): Promise<void> {
    return this.clickAt(`li[data-label="${label}"] .keep input`)
  }
}

export const dialogGone = (page: Page) => page.waitForSelector('fuseji-dialog', { state: 'detached' })
