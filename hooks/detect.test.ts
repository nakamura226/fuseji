import { describe, expect, test } from 'claude-code/testing'

import {
  type Kind,
  buildAllowlist,
  detect,
  isValidMyNumber,
  luhn,
  mask,
  normalize,
  stripBypass,
  summarize,
} from './detect'

const kinds = (text: string, allow: readonly string[] = []): Kind[] =>
  detect(text, { allow: buildAllowlist(allow) }).map(f => f.kind)

const found = (text: string): string[] =>
  detect(text).map(f => `${f.kind}:${text.slice(f.start, f.end)}`)

describe('正規化', () => {
  test('全角英数字・全角記号・全角スペースを半角にし、長さを変えない', async () => {
    const raw = '０９０－１２３４－５６７８　ＡＢＣ＠ｅｘ'
    const s = normalize(raw)
    expect(s).toBe('090-1234-5678 ABC@ex')
    expect(s.length).toBe(raw.length)
  })

  test('長音「ー」は数字に挟まれたときだけハイフンにする', async () => {
    expect(normalize('090ー1234ー5678')).toBe('090-1234-5678')
    expect(normalize('スーパー')).toBe('スーパー')
  })
})

describe('マイナンバー', () => {
  test('チェックディジット', async () => {
    expect(isValidMyNumber('123456789018')).toBe(true)
    expect(isValidMyNumber('123456789019')).toBe(false)
  })

  test('正しい番号は区切りの有無・全角を問わず検出する', async () => {
    expect(kinds('番号は123456789018です')).toEqual(['mynumber'])
    expect(kinds('1234-5678-9018')).toEqual(['mynumber'])
    expect(kinds('1234 5678 9018')).toEqual(['mynumber'])
    expect(kinds('１２３４５６７８９０１８')).toEqual(['mynumber'])
  })

  test('チェックディジットが誤っていれば検出しない', async () => {
    expect(kinds('番号は123456789019です')).toEqual([])
  })

  test('ARN の中の 12 桁（AWS アカウント ID）は除外する', async () => {
    expect(kinds('arn:aws:iam::123456789018:role/Admin')).toEqual([])
    expect(kinds('arn:aws:s3:ap-northeast-1:123456789018:bucket')).toEqual([])
  })
})

describe('クレジットカード', () => {
  test('Luhn', async () => {
    expect(luhn('4111111111111111')).toBe(true)
    expect(luhn('4111111111111112')).toBe(false)
  })

  test('Luhn が通るカード番号を検出する', async () => {
    expect(kinds('カード 4111 1111 1111 1111')).toEqual(['card'])
    expect(kinds('JCB 3530-1113-3330-0000')).toEqual(['card'])
  })

  test('Luhn が通らない、またはブランド外の番号は検出しない', async () => {
    expect(kinds('4111 1111 1111 1112')).toEqual([])
    // 13 桁のミリ秒タイムスタンプ
    expect(kinds('ts=1733200000004')).toEqual([])
  })
})

describe('API キー・秘密鍵', () => {
  // キー形式の文字列をファイルにそのまま書くとシークレットスキャナに検出されるため、
  // テスト用のダミー値は実行時に組み立てる
  const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const fake = (...parts: string[]) => parts.join('')
  const cases: [string, string][] = [
    ['Anthropic', fake('sk-', 'ant-api03-', ALNUM)],
    ['OpenAI', fake('sk-', 'proj-', ALNUM.slice(0, 30))],
    ['GitHub PAT classic', fake('gh', 'p_', ALNUM)],
    ['GitHub fine-grained', fake('github', '_pat_', '11ABCDEFG0123456789_abcdefghijklmnop')],
    ['AWS', fake('AK', 'IA', 'ABCDEFGHIJ234567')],
    ['Slack', fake('xo', 'xb-', '123456789012-abcdefghijkl')],
    [
      'JWT',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    ],
    [
      '秘密鍵',
      '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----',
    ],
  ]
  for (const [name, key] of cases) {
    test(name, async () => {
      const text = `キーは ${key} です`
      const fs = detect(text)
      expect(fs.map(f => f.kind)).toEqual(['secret'])
      expect(text.slice(fs[0]!.start, fs[0]!.end)).toBe(key)
    })
  }

  test('似ているだけの文字列は検出しない', async () => {
    expect(kinds('task-runner と sk-short')).toEqual([])
  })
})

describe('口座番号', () => {
  test('「普通」「口座」の近くの 7 桁', async () => {
    expect(kinds('三井住友銀行 渋谷支店 普通 1234567')).toEqual(['account'])
    expect(kinds('口座番号：7654321')).toEqual(['account'])
  })

  test('文脈が無い 7 桁は検出しない', async () => {
    expect(kinds('注文番号 1234567')).toEqual([])
  })
})

describe('電話番号', () => {
  test('携帯・固定・+81・ハイフンなし', async () => {
    expect(kinds('090-1234-5678')).toEqual(['phone'])
    expect(kinds('09012345678')).toEqual(['phone'])
    expect(kinds('03-1234-5678')).toEqual(['phone'])
    expect(kinds('0312345678')).toEqual(['phone'])
    expect(kinds('+81-90-1234-5678')).toEqual(['phone'])
    expect(kinds('+81 3 1234 5678')).toEqual(['phone'])
    expect(kinds('0120-123-456')).toEqual(['phone'])
  })

  test('全角数字・全角ハイフンでも検出する', async () => {
    expect(found('電話：０９０－１２３４－５６７８まで')).toEqual(['phone:０９０－１２３４－５６７８'])
    expect(kinds('０３ー１２３４ー５６７８')).toEqual(['phone'])
  })

  test('桁数が合わないもの・日付・バージョンは検出しない', async () => {
    expect(kinds('090-1234-567')).toEqual([])
    expect(kinds('2024-01-15')).toEqual([])
    expect(kinds('v0.12.3456')).toEqual([])
  })
})

describe('郵便番号', () => {
  test('〒 か「郵便番号」ラベルがあれば検出する', async () => {
    expect(found('〒100-0001')).toEqual(['postal:100-0001'])
    expect(found('郵便番号：１５０－０００２')).toEqual(['postal:１５０－０００２'])
  })

  test('ラベルの無い 123-4567 は検出しない', async () => {
    expect(kinds('部品 123-4567')).toEqual([])
  })
})

describe('住所', () => {
  test('都道府県＋市区町村＋番地なら検出する', async () => {
    expect(found('住所は東京都千代田区千代田1-1です')).toEqual(['address:東京都千代田区千代田1-1'])
    expect(kinds('大阪府大阪市北区梅田3丁目1番3号')).toEqual(['address'])
    expect(kinds('神奈川県横浜市西区みなとみらい２－３－１')).toEqual(['address'])
    expect(kinds('北海道札幌市中央区北一条西二丁目')).toEqual(['address'])
  })

  test('都道府県だけ・市区町村までの場合は検出しない', async () => {
    expect(kinds('東京都に出張します')).toEqual([])
    expect(kinds('大阪府大阪市に住んでいます')).toEqual([])
    expect(kinds('京都府の観光地')).toEqual([])
  })
})

describe('メールアドレス', () => {
  test('通常のアドレスは検出する', async () => {
    expect(found('連絡先 taro.yamada@acme.co.jp まで。')).toEqual(['email:taro.yamada@acme.co.jp'])
  })

  test('example / test 系ドメインは除外する', async () => {
    expect(kinds('user@example.com')).toEqual([])
    expect(kinds('user@example.jp')).toEqual([])
    expect(kinds('user@mail.example.co.jp')).toEqual([])
    expect(kinds('user@test.com')).toEqual([])
    expect(kinds('user@foo.test')).toEqual([])
  })
})

describe('生年月日', () => {
  test('ラベルの近くの日付（西暦・和暦）', async () => {
    expect(kinds('生年月日：1990/04/01')).toEqual(['birthday'])
    expect(kinds('誕生日は平成2年4月1日')).toEqual(['birthday'])
    expect(kinds('生年月日 昭和60年12月3日')).toEqual(['birthday'])
  })

  test('ラベルの無い日付は検出しない', async () => {
    expect(kinds('締切は2024/04/01です')).toEqual([])
  })
})

describe('人名', () => {
  test('敬称の直前・ラベルの直後', async () => {
    expect(found('田中様にご連絡ください')).toEqual(['name:田中'])
    expect(found('佐藤さんから聞きました')).toEqual(['name:佐藤'])
    expect(found('スミスさんの件')).toEqual(['name:スミス'])
    expect(found('氏名：山田 太郎')).toEqual(['name:山田 太郎'])
    expect(found('担当：鈴木')).toEqual(['name:鈴木'])
  })

  test('敬称に見えるだけの一般語は検出しない', async () => {
    expect(kinds('皆様、お疲れ様です')).toEqual([])
    expect(kinds('この仕様は新仕様です')).toEqual([])
    expect(kinds('お客様各位')).toEqual([])
    expect(kinds('店員さんに聞いた')).toEqual([])
    expect(kinds('氏名欄を埋める')).toEqual([])
    expect(kinds('宮殿と御殿')).toEqual([])
    expect(kinds('みなさん')).toEqual([])
  })
})

describe('許可リスト', () => {
  test('値（区切り・全角・+81 の違いは同一視）とドメインで除外する', async () => {
    expect(kinds('03-1234-5678', ['0312345678'])).toEqual([])
    expect(kinds('+81-3-1234-5678', ['03-1234-5678'])).toEqual([])
    expect(kinds('ME@Acme.co.jp', ['me@acme.co.jp'])).toEqual([])
    expect(kinds('a@sub.acme.co.jp と b@other.jp', ['@acme.co.jp'])).toEqual(['email'])
  })
})

describe('マスクと要約', () => {
  test('連番ラベルに置換し、同じ値には同じ番号を振る', async () => {
    const text =
      'ｔａｒｏ@acme.co.jp か 090-1234-5678、または 03-1111-2222 へ。090-1234-5678 が優先。'
    const fs = detect(text)
    expect(mask(text, fs)).toBe('[メール_1] か [電話番号_1]、または [電話番号_2] へ。[電話番号_1] が優先。')
  })

  test('全角を含む元テキストでも位置がずれない', async () => {
    const text = '番号：１２３４－５６７８－９０１８、電話：０９０１２３４５６７８'
    expect(mask(text, detect(text))).toBe('番号：[マイナンバー_1]、電話：[電話番号_1]')
  })

  test('要約は種類と件数だけで、元の値を含まない', async () => {
    const text = '123456789018 / 090-1234-5678 / 03-1234-5678 / a@acme.co.jp'
    const s = summarize(detect(text))
    expect(s).toBe('マイナンバー1件・電話番号2件・メール1件')
    expect(s.includes('090')).toBe(false)
  })

  test('コードブロックの中も検査する', async () => {
    expect(kinds('```csv\nname,tel\n田中,090-1234-5678\n```')).toEqual(['phone'])
  })
})

describe('バイパス', () => {
  test('先頭の [allow-pii] を外す', async () => {
    expect(stripBypass('[allow-pii] 090-1234-5678')).toBe('090-1234-5678')
    expect(stripBypass('  [allow-pii]本文')).toBe('本文')
    expect(stripBypass('本文 [allow-pii]')).toBe(null)
  })
})
