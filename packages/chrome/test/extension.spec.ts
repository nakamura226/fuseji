import { Dialog, dialogGone, expect, open, paste, test } from './helpers'

const PII = '田中様の電話は090-1234-5678、メールは taro@acme.co.jp です'
const MASKED = '[氏名_1]様の電話は[電話番号_1]、メールは [メール_1] です'

const value = {
  ta: (page: import('@playwright/test').Page) => page.inputValue('#ta'),
  ce: (page: import('@playwright/test').Page) => page.locator('#ce').innerText(),
  pm: (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__pmText() as string),
  quill: (page: import('@playwright/test').Page) =>
    page.evaluate(() => ((window as any).__quillText() as string).replace(/\n$/, '')),
}

test.describe('textarea', () => {
  test('検出なしならダイアログを出さず、ブラウザ標準の貼り付けのまま', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', 'README を直してください')
    await expect.poll(() => value.ta(page)).toBe('README を直してください')
    expect(await page.locator('fuseji-dialog').count()).toBe(0)
  })

  test('ダイアログは種類と件数・伏せ字の文脈を出し、元の値は出さない', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', PII)
    const d = await Dialog.wait(page)
    const text = await d.text()
    expect(text).toContain('電話番号1件・メール1件・人名（推定）1件')
    expect(text).toContain('[電話番号_1]')
    expect(text).toContain('[メール_1]')
    expect(text).not.toContain('090-1234-5678')
    expect(text).not.toContain('taro@acme.co.jp')
    expect(text).not.toContain('田中')
    // 確認中は入力欄に何も入っていない
    expect(await value.ta(page)).toBe('')
    // 既定のフォーカスは「伏せ字にして貼り付け」
    expect(await d.activeButton()).toBe('mask')
  })

  test('「伏せ字にして貼り付け」は元のカーソル位置に伏せ字を入れる', async ({ page }) => {
    await open(page)
    await page.fill('#ta', '前後')
    await page.focus('#ta')
    await page.evaluate(() => (document.getElementById('ta') as HTMLTextAreaElement).setSelectionRange(1, 1))
    await paste(page, '#ta', PII)
    const d = await Dialog.wait(page)
    await d.click('mask')
    await dialogGone(page)
    await expect.poll(() => value.ta(page)).toBe(`前${MASKED}後`)
    // フォーカスは入力欄に戻り、カーソルは挿入した文の直後
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('ta')
    expect(await page.evaluate(() => (document.getElementById('ta') as HTMLTextAreaElement).selectionStart)).toBe(
      1 + MASKED.length,
    )
  })

  test('「そのまま貼り付け」は元のまま入れる', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', PII)
    const d = await Dialog.wait(page)
    await d.click('plain')
    await expect.poll(() => value.ta(page)).toBe(PII)
  })

  test('「キャンセル」は何も入れない', async ({ page }) => {
    await open(page)
    await page.fill('#ta', '既存')
    await paste(page, '#ta', PII)
    const d = await Dialog.wait(page)
    await d.click('cancel')
    await dialogGone(page)
    expect(await value.ta(page)).toBe('既存')
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('ta')
  })

  test('Esc はキャンセル、Enter は伏せ字にして貼り付け', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', PII)
    await Dialog.wait(page)
    await page.keyboard.press('Escape')
    await dialogGone(page)
    expect(await value.ta(page)).toBe('')

    await paste(page, '#ta', PII)
    await Dialog.wait(page)
    await page.keyboard.press('Enter')
    await dialogGone(page)
    await expect.poll(() => value.ta(page)).toBe(MASKED)
  })

  test('Enter はページ側に漏れない（送信ボタンなどが反応しない）', async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      ;(window as any).__keys = 0
      document.addEventListener('keydown', () => (window as any).__keys++, true)
    })
    await paste(page, '#ta', PII)
    await Dialog.wait(page)
    const before = await page.evaluate(() => (window as any).__keys as number) // Ctrl+V の分
    await page.keyboard.press('Enter')
    await dialogGone(page)
    expect(await page.evaluate(() => (window as any).__keys)).toBe(before)
  })

  test('「この項目は伏せない」にした項目だけ元の値を残す（番号はずらさない）', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', PII)
    const d = await Dialog.wait(page)
    await d.keep('[電話番号_1]')
    await d.click('mask')
    await expect.poll(() => value.ta(page)).toBe('[氏名_1]様の電話は090-1234-5678、メールは [メール_1] です')
  })

  test('強い警告（マイナンバー）は見出しが変わる', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', '個人番号は 1234-5678-9018 です')
    const d = await Dialog.wait(page)
    expect(await d.text()).toContain('機密情報が含まれています')
    await d.click('mask')
    await expect.poll(() => value.ta(page)).toBe('個人番号は [マイナンバー_1] です')
  })
})

test.describe('素の contenteditable', () => {
  test('伏せ字・そのまま・キャンセル', async ({ page }) => {
    await open(page)
    await paste(page, '#ce', PII)
    await (await Dialog.wait(page)).click('mask')
    await expect.poll(() => value.ce(page)).toBe(MASKED)

    await page.evaluate(() => (document.getElementById('ce')!.textContent = ''))
    await paste(page, '#ce', PII)
    await (await Dialog.wait(page)).click('plain')
    await expect.poll(() => value.ce(page)).toBe(PII)

    await page.evaluate(() => (document.getElementById('ce')!.textContent = '既存'))
    await paste(page, '#ce', PII)
    await (await Dialog.wait(page)).click('cancel')
    await dialogGone(page)
    expect(await value.ce(page)).toBe('既存')
  })
})

test.describe('ProseMirror（claude.ai / chatgpt.com の入力欄と同じ）', () => {
  test('伏せ字にして貼り付け（複数行）', async ({ page }) => {
    await open(page)
    await paste(page, '#pm-editor', `1行目 ${PII}\n2行目 090-1234-5678`)
    await (await Dialog.wait(page)).click('mask')
    await expect.poll(() => value.pm(page)).toBe(`1行目 ${MASKED}\n2行目 [電話番号_1]`)
  })

  test('そのまま貼り付け・キャンセル', async ({ page }) => {
    await open(page)
    await paste(page, '#pm-editor', PII)
    await (await Dialog.wait(page)).click('plain')
    await expect.poll(() => value.pm(page)).toBe(PII)

    await paste(page, '#pm-editor', PII)
    await (await Dialog.wait(page)).click('cancel')
    await dialogGone(page)
    expect(await value.pm(page)).toBe(PII)
  })

  test('元のカーソル位置に入る', async ({ page }) => {
    await open(page)
    await page.focus('#pm-editor')
    await page.keyboard.type('前後')
    await page.keyboard.press('ArrowLeft')
    await paste(page, '#pm-editor', PII)
    await (await Dialog.wait(page)).click('mask')
    await expect.poll(() => value.pm(page)).toBe(`前${MASKED}後`)
  })

  test('chatgpt.com でも同じように動く', async ({ page }) => {
    await open(page, 'https://chatgpt.com')
    await paste(page, '#pm-editor', PII)
    await (await Dialog.wait(page)).click('mask')
    await expect.poll(() => value.pm(page)).toBe(MASKED)
  })
})

test.describe('Quill（gemini.google.com の入力欄と同じ）', () => {
  test('伏せ字にして貼り付け', async ({ page }) => {
    await open(page, 'https://gemini.google.com')
    await paste(page, '#quill .ql-editor', PII)
    await (await Dialog.wait(page)).click('mask')
    await expect.poll(() => value.quill(page)).toBe(MASKED)
  })
})

test.describe('設定画面', () => {
  test('サイトを OFF にすると、そのサイトでは検査しない', async ({ page, context, extId }) => {
    const options = await context.newPage()
    await options.goto(`chrome-extension://${extId}/options.html`)
    await options.locator('input[name="site-claude"]').uncheck()
    await expect(options.locator('#status')).toHaveText('保存しました')

    await open(page)
    await paste(page, '#ta', PII)
    await expect.poll(() => value.ta(page)).toBe(PII)
    expect(await page.locator('fuseji-dialog').count()).toBe(0)
  })

  test('カテゴリの OFF と許可リストが効く', async ({ page, context, extId }) => {
    const options = await context.newPage()
    await options.goto(`chrome-extension://${extId}/options.html`)
    await options.locator('input[name="kind-name"]').uncheck()
    await options.fill('#allow', '@acme.co.jp\n０９０１２３４５６７８')
    await expect
      .poll(() => options.evaluate(() => chrome.storage.sync.get('settings').then(r => r.settings)))
      .toMatchObject({ kinds: { name: false }, allow: ['@acme.co.jp', '０９０１２３４５６７８'] })
    await options.close()

    await open(page)
    await paste(page, '#ta', PII)
    await expect.poll(() => value.ta(page)).toBe(PII)
    expect(await page.locator('fuseji-dialog').count()).toBe(0)
  })

  test('一定文字数未満の貼り付けはスキップする', async ({ page, context, extId }) => {
    const options = await context.newPage()
    await options.goto(`chrome-extension://${extId}/options.html`)
    await options.fill('#minLength', '20')
    await options.locator('#minLength').dispatchEvent('change')
    await expect(options.locator('#status')).toHaveText('保存しました')
    await options.close()

    await open(page)
    await paste(page, '#ta', '090-1234-5678')
    await expect.poll(() => value.ta(page)).toBe('090-1234-5678')
    await page.fill('#ta', '')
    await paste(page, '#ta', PII)
    await Dialog.wait(page)
  })
})

test.describe('失敗したとき', () => {
  test('入力欄に挿入できなければ案内を出し、選んだ内容をコピーできる', async ({ page }) => {
    await open(page)
    await paste(page, '#dead', PII)
    await (await Dialog.wait(page)).click('mask')
    const d = await Dialog.wait(page)
    expect(await d.text()).toContain('入力欄に挿入できませんでした')
    await d.click('copy')
    await dialogGone(page)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MASKED)
  })

  test('想定外のエラーでは素通りさせず、警告ダイアログで選ばせる', async ({ page }) => {
    await open(page, 'https://harness.test')
    const text = `BOOM ${PII}`
    await paste(page, '#ta', text)
    const d = await Dialog.wait(page)
    expect(await d.text()).toContain('貼り付ける内容を確認できませんでした')
    // 既定はキャンセル（Enter でも貼り付けない）
    expect(await d.activeButton()).toBe('cancel')
    await page.keyboard.press('Enter')
    await dialogGone(page)
    expect(await value.ta(page)).toBe('')
  })
})

test.describe('大量の検出（CSV ログなど）', () => {
  /** id,電話,メールの CSV。行ごとに異なるダミー値（電話は 090-1234-1000 から順に） */
  const tel = (i: number) => `090-${1234 + Math.floor(i / 9000)}-${1000 + (i % 9000)}`
  const csv = (rows: number) =>
    ['id,tel,email', ...Array.from({ length: rows }, (_, i) => `${i},${tel(i)},user${i}@acme.co.jp`)].join('\n')

  test('種類ごとにまとめ、各種類は先頭の数件だけ表示する。Enter 1 回で全部伏せる', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', csv(30))
    const d = await Dialog.wait(page)
    const text = await d.text()
    expect(text).toContain('電話番号30件・メール30件')
    expect(text).toContain('種類ごとにまとめています')
    expect(await d.count('section[data-kind]')).toBe(2)
    expect(await d.count('section[data-kind="phone"] li.item')).toBe(3)
    expect(text).toContain('ほか 27 件を表示')
    await page.keyboard.press('Enter')
    await dialogGone(page)
    const v = await value.ta(page)
    expect(v.split('\n')[1]).toBe('0,[電話番号_1],[メール_1]')
    expect(v.split('\n')[30]).toBe('29,[電話番号_30],[メール_30]')
    expect(v).not.toContain('acme')
  })

  test('「この種類はすべて伏せない」はまだ表示していない項目にも効く', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', csv(30))
    const d = await Dialog.wait(page)
    await d.keepKind('email')
    expect(await d.kindState('email')).toBe('checked')
    await d.click('mask')
    const v = await value.ta(page)
    expect(v.split('\n')[30]).toBe('29,[電話番号_30],user29@acme.co.jp')
    expect(v).not.toContain('090-1234')
  })

  test('「ほか N 件を表示」で続きを出し、個別に外すと種類のチェックは中間状態になる', async ({ page }) => {
    await open(page)
    await paste(page, '#ta', csv(60))
    const d = await Dialog.wait(page)
    await d.more('phone')
    expect(await d.count('section[data-kind="phone"] li.item')).toBe(53)
    expect(await d.text()).toContain('ほか 7 件を表示')
    await d.more('phone')
    expect(await d.count('section[data-kind="phone"] li.item')).toBe(60)
    expect(await d.count('section[data-kind="phone"] button.more')).toBe(0)

    await d.keepKind('phone')
    await d.keep('[電話番号_60]')
    expect(await d.kindState('phone')).toBe('mixed')
    await d.click('mask')
    const lines = (await value.ta(page)).split('\n')
    expect(lines[1]).toBe('0,090-1234-1000,[メール_1]')
    expect(lines[60]).toBe('59,[電話番号_60],[メール_60]')
  })

  test('1 万行でもダイアログは軽く、描画する項目は少しだけ', async ({ page }) => {
    await open(page)
    const start = Date.now()
    await paste(page, '#ta', csv(10000))
    const d = await Dialog.wait(page)
    const elapsed = Date.now() - start
    expect(await d.count('li.item')).toBe(6)
    expect(await d.text()).toContain('電話番号10000件・メール10000件')
    expect(elapsed).toBeLessThan(5000)
    await page.keyboard.press('Enter')
    await dialogGone(page)
    const v = await value.ta(page)
    expect(v).not.toContain('acme')
    expect(v.split('\n')[10000]).toBe('9999,[電話番号_10000],[メール_10000]')
  })
})

test.describe('JSON', () => {
  test('JSON を貼って「伏せ字にして貼り付け」すると、結果は JSON として読める', async ({ page }) => {
    await open(page)
    const json = JSON.stringify(
      [
        { 氏名: '山田 太郎', tel: '090-1234-5678', email: 'taro@acme.co.jp', zip: '100-0001' },
        { name: '田中花子', tel: '03-1234-5678', email: 'hanako@acme.co.jp', birthday: '1990-04-01' },
      ],
      null,
      2,
    )
      // 引用符の無い数値（オブジェクトの値と配列の要素）も入れる
      .replace('"zip": "100-0001"', '"zip": "100-0001",\n    "mynumber": 123456789018,\n    "cards": [4111111111111111, 1]')
    await paste(page, '#ta', json)
    await (await Dialog.wait(page)).click('mask')
    await dialogGone(page)
    const v = await value.ta(page)
    expect(v).not.toContain('acme')
    expect(JSON.parse(v)).toEqual([
      {
        氏名: '[氏名_1]',
        tel: '[電話番号_1]',
        email: '[メール_1]',
        zip: '[郵便番号_1]',
        mynumber: '[マイナンバー_1]',
        cards: ['[カード番号_1]', 1],
      },
      { name: '[氏名_2]', tel: '[電話番号_2]', email: '[メール_2]', birthday: '[生年月日_1]' },
    ])
  })
})
