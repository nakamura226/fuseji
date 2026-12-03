import { describe, expect, test } from 'claude-code/testing'

const PII = '田中様の電話は090-1234-5678、メールは taro@acme.co.jp です'
const DROP = '個人情報の可能性があるため送信を止めました'

import type { TestBody } from 'claude-code/testing'

type On = Parameters<TestBody>[1]

/** 人がプロンプト欄で Enter を押して送った入力 */
const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } })

/**
 * エンジンの代わりをするフックを並べる。
 * - AskUserQuestion には `answer` で答える（関数なら呼んで、例外ならダイアログを閉じた扱い）
 * - prompt.submit の最下層で、実際に送られた本文を `entered` に記録する
 * - 設定ファイルは `userFile` があればその内容を返す（Error なら確認自体が失敗する）
 */
function engine(
  on: On,
  answer: string | (() => never),
  userFile?: string | Error,
): { entered: string[]; asked: string[] } {
  const entered: string[] = []
  const asked: string[] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    asked.push(e.questions[0]!.question)
    if (typeof answer === 'function') return { deny: 'dismissed' }
    return { result: { answers: { [e.questions[0]!.question]: answer } } } as never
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
  return { entered, asked }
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
