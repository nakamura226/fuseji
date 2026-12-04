import { describe, expect, test } from 'claude-code/testing'

const PII = '田中様の電話は090-1234-5678、メールは taro@acme.co.jp です'
const DROP = '個人情報の可能性があるため送信を止めました'

import type { TestBody } from 'claude-code/testing'

type On = Parameters<TestBody>[1]

/** 人がプロンプト欄で Enter を押して送った入力 */
const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } })

type Asked = { question: string; options: string[]; multiSelect: boolean; header: string }

/**
 * エンジンの代わりをするフックを並べる。
 * - AskUserQuestion には `answer` で答える。配列なら質問のたびに先頭から順に答える
 *   （関数なら呼んで、例外ならダイアログを閉じた扱い）
 * - prompt.submit の最下層で、実際に送られた本文を `entered` に記録する
 * - 設定ファイルは `userFile` があればその内容を返す（Error なら確認自体が失敗する）
 */
function engine(
  on: On,
  answer: string | readonly (string | (() => never))[] | (() => never),
  userFile?: string | Error,
): { entered: string[]; asked: string[]; asks: Asked[] } {
  const entered: string[] = []
  const asked: string[] = []
  const asks: Asked[] = []
  const answers = Array.isArray(answer) ? [...answer] : [answer]
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const q = e.questions[0]!
    asked.push(q.question)
    asks.push({
      question: q.question,
      options: q.options.map((o: { label: string }) => o.label),
      multiSelect: q.multiSelect,
      header: q.header,
    })
    const a = Array.isArray(answer) ? answers.shift() : answer
    if (a === undefined || typeof a === 'function') return { deny: 'dismissed' }
    return { result: { answers: { [q.question]: a } } } as never
  })
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/me' : undefined }) as never)
  on('fs.exists', () => {
    if (userFile instanceof Error) throw userFile
    return { value: userFile !== undefined } as never
  })
  on('fs.read', () => ({ value: userFile }) as never)
  on('prompt.submit', (_, e) => {
    entered.push(e.text)
    return { text: e.text }
  })
  return { entered, asked, asks }
}

describe('検出なし', () => {
  test('そのまま送られ、ダイアログは出ない', async ($, on) => {
    const { entered, asked } = engine(on, 'そのまま送信')
    const r = await $.prompt.submit(typed('こんにちは。README を直して'))
    expect(r).toEqual({ text: 'こんにちは。README を直して' })
    expect(entered).toEqual(['こんにちは。README を直して'])
    expect(asked).toEqual([])
  })
})

describe('検出あり', () => {
  test('質問文は種類と件数だけで、元の値を含まない', async ($, on) => {
    const { asked } = engine(on, 'キャンセル')
    await $.prompt.submit(typed(PII))
    expect(asked).toEqual([
      '送信前の確認：電話番号1件・メール1件・人名（推定）1件が含まれている可能性があります。どうしますか?',
    ])
    expect(asked[0]!.includes('090')).toBe(false)
    expect(asked[0]!.includes('acme')).toBe(false)
  })

  test('「マスクして送信」は連番ラベルに置き換えて送る', async ($, on) => {
    const { entered } = engine(on, 'マスクして送信')
    const r = await $.prompt.submit(typed(PII))
    const masked = '[氏名_1]様の電話は[電話番号_1]、メールは [メール_1] です'
    expect(entered).toEqual([masked])
    expect(r).toEqual({ text: masked })
  })

  test('「そのまま送信」は元のまま送る', async ($, on) => {
    const { entered } = engine(on, 'そのまま送信')
    await $.prompt.submit(typed(PII))
    expect(entered).toEqual([PII])
  })

  test('「キャンセル」は送信を止める', async ($, on) => {
    const { entered } = engine(on, 'キャンセル')
    const r = await $.prompt.submit(typed(PII))
    expect(r).toEqual({ drop: DROP })
    expect(entered).toEqual([])
  })

  test('「Other」に自由入力された答えも止める', async ($, on) => {
    const { entered } = engine(on, 'うーん')
    expect(await $.prompt.submit(typed(PII))).toEqual({ drop: DROP })
    expect(entered).toEqual([])
  })

  test('ダイアログを閉じた（ask が reject した）ら止める', async ($, on) => {
    const { entered } = engine(on, () => {
      throw new Error('dismissed')
    })
    expect(await $.prompt.submit(typed(PII))).toEqual({ drop: DROP })
    expect(entered).toEqual([])
  })
})

describe('対象外の入力', () => {
  test('スラッシュコマンドは検査しない', async ($, on) => {
    const { entered, asked } = engine(on, 'キャンセル')
    const line = '/review 090-1234-5678'
    await $.prompt.submit({ ...typed(line), command: { name: 'review', args: '090-1234-5678' } })
    expect(asked).toEqual([])
    expect(entered).toEqual([line])
  })

  test('バックグラウンドタスクの通知など自動で届くプロンプトは検査しない', async ($, on) => {
    const { entered, asked } = engine(on, 'キャンセル')
    await $.prompt.submit({ text: PII, wait: false, origin: { kind: 'task-notification' } })
    expect(asked).toEqual([])
    expect(entered).toEqual([PII])
  })
})

describe('fail-closed', () => {
  test('フックが途中で例外を投げたら、next 前なので止める', async ($, on) => {
    // 設定ファイルの確認で失敗させる
    const { entered } = engine(on, 'そのまま送信', new Error('disk gone'))
    expect(await $.prompt.submit(typed(PII))).toEqual({ drop: DROP })
    expect(entered).toEqual([])
  })
})

describe('バイパスと許可リスト', () => {
  test('先頭の [allow-pii] は検査を飛ばし、タグを外して送る', async ($, on) => {
    const { entered, asked } = engine(on, 'キャンセル')
    await $.prompt.submit(typed(`[allow-pii] ${PII}`))
    expect(entered).toEqual([PII])
    expect(asked).toEqual([])
  })

  test('mod の設定の許可リストに入っている値は検出しない', { options: { allowlist: ['0312345678'] } }, async ($, on) => {
    const { entered, asked } = engine(on, 'キャンセル')
    await $.prompt.submit(typed('会社の代表番号は 03-1234-5678 です'))
    expect(asked).toEqual([])
    expect(entered).toEqual(['会社の代表番号は 03-1234-5678 です'])
  })

  test('~/.claude/fuseji.json の allow / disable も効く', async ($, on) => {
    const file = JSON.stringify({ allow: ['@acme.co.jp', '090-1234-5678'], disable: ['name'] })
    const { entered, asked } = engine(on, 'キャンセル', file)
    await $.prompt.submit(typed(PII))
    expect(asked).toEqual([])
    expect(entered).toEqual([PII])
  })

  test('設定ファイルが壊れていても検査は続ける', async ($, on) => {
    const { asked } = engine(on, 'キャンセル', '{ not json')
    expect(await $.prompt.submit(typed(PII))).toEqual({ drop: DROP })
    expect(asked.length).toBe(1)
  })
})

describe('種類を選んでマスク', () => {
  const PICK = '選ばなかった種類はそのまま送信します。どの種類をマスクしますか?'

  test('検出が 2 種類以上なら 1 問目に「種類を選んでマスク」が出る', async ($, on) => {
    const { asks } = engine(on, 'キャンセル')
    await $.prompt.submit(typed(PII))
    expect(asks[0]!.options).toEqual(['マスクして送信', '種類を選んでマスク', 'そのまま送信', 'キャンセル'])
  })

  test('検出が 1 種類なら出さない', async ($, on) => {
    const { asks } = engine(on, 'キャンセル')
    await $.prompt.submit(typed('連絡先は 090-1234-5678 と 03-1234-5678 です'))
    expect(asks[0]!.options).toEqual(['マスクして送信', 'そのまま送信', 'キャンセル'])
  })

  test('2 問目は複数選択で、選んだ種類だけマスクする（番号は全体で振る）', async ($, on) => {
    const { asks, entered } = engine(on, ['種類を選んでマスク', '電話番号1件, 人名（推定）1件'])
    await $.prompt.submit(typed(PII))
    expect(asks[1]).toEqual({
      question: PICK,
      options: ['電話番号1件', 'メール1件', '人名（推定）1件'],
      multiSelect: true,
      header: '個人情報',
    })
    expect(entered).toEqual(['[氏名_1]様の電話は[電話番号_1]、メールは taro@acme.co.jp です'])
  })

  test('2 問目の質問文・選択肢にも元の値を出さない', async ($, on) => {
    const { asks } = engine(on, ['種類を選んでマスク', 'キャンセル'])
    await $.prompt.submit(typed(PII))
    const shown = JSON.stringify(asks)
    expect(shown.includes('090')).toBe(false)
    expect(shown.includes('acme')).toBe(false)
    expect(shown.includes('田中')).toBe(false)
  })

  test('5 種類以上なら機密情報を 1 つにまとめ、それでも多ければ最後にまとめる', async ($, on) => {
    const text =
      '番号 123456789018、カード 4111 1111 1111 1111、田中様 090-1234-5678 taro@acme.co.jp 〒100-0001 生年月日：1990/04/01'
    const { asks, entered } = engine(on, ['種類を選んでマスク', '機密情報（マイナンバー1件・クレジットカード番号1件）'])
    await $.prompt.submit(typed(text))
    expect(asks[1]!.options).toEqual([
      '機密情報（マイナンバー1件・クレジットカード番号1件）',
      '電話番号1件',
      '郵便番号1件',
      'メール1件・生年月日1件・人名（推定）1件',
    ])
    expect(entered).toEqual([
      '番号 [マイナンバー_1]、カード [カード番号_1]、田中様 090-1234-5678 taro@acme.co.jp 〒100-0001 生年月日：1990/04/01',
    ])
  })

  test('2 問目を閉じた・選択肢に無い答え（Other）は止める', async ($, on) => {
    const closed = engine(on, ['種類を選んでマスク', () => {
      throw new Error('dismissed')
    }])
    expect(await $.prompt.submit(typed(PII))).toEqual({ drop: DROP })
    expect(closed.entered).toEqual([])
  })

  test('2 問目に Other で自由入力されたら止める', async ($, on) => {
    const { entered } = engine(on, ['種類を選んでマスク', 'メールだけ'])
    expect(await $.prompt.submit(typed(PII))).toEqual({ drop: DROP })
    expect(entered).toEqual([])
  })
})
