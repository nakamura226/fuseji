import { describe, expect, test } from 'vitest'

import {
  type Kind,
  buildAllowlist,
  detect,
  isValidMyNumber,
  label,
  luhn,
  mask,
  normalize,
  obscure,
  previews,
  stripBypass,
  summarize,
} from '../src/index'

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

describe('ラベル・部分マスク', () => {
  const text = '田中様（090-1234-5678）と佐藤さん（090-1234-5678 / 03-1111-2222）'

  test('同じ値には同じラベルを振る', () => {
    expect(label(detect(text)).map(f => f.label)).toEqual([
      '[氏名_1]',
      '[電話番号_1]',
      '[氏名_2]',
      '[電話番号_1]',
      '[電話番号_2]',
    ])
  })

  test('keep に入れたラベルは残し、他の番号はずらさない', () => {
    const fs = detect(text)
    expect(mask(text, fs, new Set(['[電話番号_1]', '[氏名_1]']))).toBe(
      '田中様（090-1234-5678）と[氏名_2]さん（090-1234-5678 / [電話番号_2]）',
    )
  })

  test('全部 keep なら元のまま', () => {
    const fs = detect(text)
    expect(mask(text, fs, new Set(label(fs).map(f => f.label)))).toBe(text)
  })
})

describe('プレビュー', () => {
  test('前後の文脈を付け、文脈中の他の検出箇所もラベルにする', () => {
    const text = 'こんにちは。連絡先は 090-1234-5678 と taro@acme.co.jp です。よろしく'
    const ps = previews(text, detect(text), 8)
    expect(ps).toEqual([
      { before: 'ちは。連絡先は ', label: '[電話番号_1]', after: ' と [メール_', clippedStart: true, clippedEnd: true },
      { before: '番号_1] と ', label: '[メール_1]', after: ' です。よろしく', clippedStart: true, clippedEnd: false },
    ])
    for (const p of ps) {
      const shown = p.before + p.label + p.after
      expect(shown.includes('5678')).toBe(false)
      expect(shown.includes('acme')).toBe(false)
    }
  })
})

describe('ぼかし表示', () => {
  test('区切りは残し、中身の大半を伏せる', () => {
    expect(obscure('phone', '090-1234-5678')).toBe('09•-••••-••78')
    expect(obscure('name', '田中')).toBe('田•')
    expect(obscure('email', 'taro@acme.co.jp')).toBe('ta••@••••.••.jp')
  })

  test('マイナンバー・カード・口座は末尾 2 桁だけ', () => {
    expect(obscure('mynumber', '1234-5678-9018')).toBe('••••-••••-••18')
    expect(obscure('card', '4111 1111 1111 1111')).toBe('•••• •••• •••• ••11')
  })

  test('秘密情報は先頭 4 文字だけ', () => {
    const key = ['sk-', 'ant-', 'api03-', 'abcdefghijklmnopqrstuvwxyz'].join('')
    const o = obscure('secret', key)
    expect(o).toBe('sk-a••••…')
    expect(o.includes('api03')).toBe(false)
  })
})

describe('仕様の確認（拡張で使うケース）', () => {
  test('マイナンバーは全角ハイフン区切りでも検出し、誤ったチェックディジットは無視する', () => {
    expect(kinds('個人番号 １２３４－５６７８－９０１８')).toEqual(['mynumber'])
    expect(kinds('個人番号 1234-5678-9017')).toEqual([])
  })

  test('「名前：」ラベルの直後の人名', () => {
    expect(found('名前：高橋はなこ')).toEqual(['name:高橋はなこ'])
  })

  test('人名の陰性：敬称もラベルも無い', () => {
    expect(kinds('田中が言うには')).toEqual([])
  })

  test('住所の陰性：番地の無い住所', () => {
    expect(kinds('神奈川県横浜市西区で開催')).toEqual([])
  })
})

describe('JSON', () => {
  /** JSON のオブジェクト 1 行。値は文字列（数値にしたいときは raw に渡す） */
  const obj = (fields: Record<string, string>, raw: Record<string, string> = {}) =>
    JSON.stringify(fields).replace(/}$/, Object.entries(raw).map(([k, v]) => `,"${k}":${v}`).join('') + '}')

  describe('引用符の中の値（ラベル不要の種類）', () => {
    test('電話・メール・マイナンバー・カード・住所', () => {
      const text = obj({
        tel: '090-1234-5678',
        email: 'taro@acme.co.jp',
        my_number: '123456789018',
        card: '4111111111111111',
        address: '東京都千代田区千代田1-1',
      })
      expect(found(text)).toEqual([
        'phone:090-1234-5678',
        'email:taro@acme.co.jp',
        'mynumber:123456789018',
        'card:4111111111111111',
        'address:東京都千代田区千代田1-1',
      ])
    })

    test('API キー', () => {
      const key = ['gh', 'p_', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('')
      expect(found(obj({ token: key }))).toEqual([`secret:${key}`])
    })

    test('数値のまま書かれたマイナンバー・電話', () => {
      expect(kinds(obj({}, { mynumber: '123456789018' }).replace('{,', '{'))).toEqual(['mynumber'])
    })

    test('整形された（インデント・改行付きの）JSON', () => {
      const text = JSON.stringify({ customer: { tel: '03-1234-5678', mail: 'hanako@acme.co.jp' } }, null, 2)
      expect(kinds(text)).toEqual(['phone', 'email'])
    })
  })

  describe('日本語のキー', () => {
    test('"氏名" "お名前" "名前" "担当"', () => {
      expect(found(obj({ 氏名: '山田 太郎' }))).toEqual(['name:山田 太郎'])
      expect(found(obj({ お名前: '田中' }))).toEqual(['name:田中'])
      expect(found('{ "名前" : "佐藤はなこ" }')).toEqual(['name:佐藤はなこ'])
      expect(found(obj({ 担当: '鈴木' }))).toEqual(['name:鈴木'])
    })

    test('"郵便番号"', () => {
      expect(found(obj({ 郵便番号: '100-0001' }))).toEqual(['postal:100-0001'])
      expect(found('{"郵便番号": "1000001"}')).toEqual(['postal:1000001'])
    })

    test('"生年月日" "誕生日"（西暦・和暦）', () => {
      expect(found(obj({ 生年月日: '1990-04-01' }))).toEqual(['birthday:1990-04-01'])
      expect(found(obj({ 誕生日: '平成2年4月1日' }))).toEqual(['birthday:平成2年4月1日'])
    })
  })

  describe('英語のキー', () => {
    test('人名：name / full_name / customer_name など（値が日本語のときだけ）', () => {
      expect(found(obj({ name: '田中太郎' }))).toEqual(['name:田中太郎'])
      expect(found(obj({ full_name: '山田 花子' }))).toEqual(['name:山田 花子'])
      expect(found(obj({ customerName: 'サトウ' }))).toEqual(['name:サトウ'])
      expect(found(obj({ last_name: '高橋', first_name: 'はなこ' }))).toEqual(['name:高橋', 'name:はなこ'])
    })

    test('郵便番号：zip / zipcode / postal_code / postcode', () => {
      expect(found(obj({ zip: '100-0001' }))).toEqual(['postal:100-0001'])
      expect(found(obj({ zipcode: '1000001' }))).toEqual(['postal:1000001'])
      expect(found(obj({ postal_code: '150-0002' }))).toEqual(['postal:150-0002'])
      expect(found(obj({ postCode: '150-0002' }))).toEqual(['postal:150-0002'])
    })

    test('生年月日：birthday / birth_date / date_of_birth / dob', () => {
      expect(found(obj({ birthday: '1990-04-01' }))).toEqual(['birthday:1990-04-01'])
      expect(found(obj({ birth_date: '1985/12/03' }))).toEqual(['birthday:1985/12/03'])
      expect(found(obj({ dateOfBirth: '2001-02-03' }))).toEqual(['birthday:2001-02-03'])
      expect(found(obj({ dob: '1970-01-01' }))).toEqual(['birthday:1970-01-01'])
    })
  })

  describe('伏せ字にした結果', () => {
    test('値が文字列なら、伏せ字にしても JSON として読める', () => {
      const text = JSON.stringify(
        { 氏名: '山田 太郎', name: '田中太郎', tel: '090-1234-5678', zip: '100-0001', birthday: '1990-04-01', note: 'メモ' },
        null,
        2,
      )
      const masked = mask(text, detect(text))
      expect(JSON.parse(masked)).toEqual({
        氏名: '[氏名_1]',
        name: '[氏名_2]',
        tel: '[電話番号_1]',
        zip: '[郵便番号_1]',
        birthday: '[生年月日_1]',
        note: 'メモ',
      })
    })

    test('引用符の無い数値は、引用符付きのラベルにする（オブジェクトの値）', () => {
      const text = '{"mynumber": 123456789018, "tel": 09012345678, "card":4111111111111111}'
      const masked = mask(text, detect(text))
      expect(masked).toBe('{"mynumber": "[マイナンバー_1]", "tel": "[電話番号_1]", "card":"[カード番号_1]"}')
      expect(JSON.parse(masked)).toEqual({ mynumber: '[マイナンバー_1]', tel: '[電話番号_1]', card: '[カード番号_1]' })
    })

    test('引用符の無い数値は、引用符付きのラベルにする（配列の要素）', () => {
      const text = '{"numbers": [123456789018, 4111111111111111, 123456789018], "count": 3}'
      const masked = mask(text, detect(text))
      expect(JSON.parse(masked)).toEqual({
        numbers: ['[マイナンバー_1]', '[カード番号_1]', '[マイナンバー_1]'],
        count: 3,
      })
    })

    test('整形された JSON（改行・インデント付き）でも引用符を付ける', () => {
      const text = '{\n  "ids": [\n    1,\n    123456789018\n  ],\n  "mynumber": 123456789018\n}'
      const masked = mask(text, detect(text))
      expect(JSON.parse(masked)).toEqual({ ids: [1, '[マイナンバー_1]'], mynumber: '[マイナンバー_1]' })
    })

    test('一部を残しても、残した数値はそのまま', () => {
      const text = '{"mynumber": 123456789018, "card": 4111111111111111}'
      expect(JSON.parse(mask(text, detect(text), new Set(['[カード番号_1]'])))).toEqual({
        mynumber: '[マイナンバー_1]',
        card: 4111111111111111,
      })
    })

    test('JSON の値の位置でなければ引用符を付けない（CSV・文章・YAML）', () => {
      const csv = 'id,mynumber,tel\n1,123456789018,09012345678'
      expect(mask(csv, detect(csv))).toBe('id,mynumber,tel\n1,[マイナンバー_1],[電話番号_1]')
      const prose = '電話: 09012345678, 携帯: 080-1111-2222。'
      expect(mask(prose, detect(prose))).toBe('電話: [電話番号_1], 携帯: [電話番号_2]。')
      const yaml = 'tel: 09012345678\nmynumber: 123456789018'
      expect(mask(yaml, detect(yaml))).toBe('tel: [電話番号_1]\nmynumber: [マイナンバー_1]')
      const text = '配列 [123456789018 と 09012345678] の話'
      expect(mask(text, detect(text))).toBe('配列 [[マイナンバー_1] と [電話番号_1]] の話')
    })
  })

  describe('陰性', () => {
    test('一般語・ファイル名・英字の name は人名にしない', () => {
      expect(kinds(obj({ name: 'README' }))).toEqual([])
      expect(kinds(obj({ name: 'fuseji-chrome' }))).toEqual([])
      expect(kinds(obj({ name: 'Taro Yamada' }))).toEqual([])
      expect(kinds(obj({ name: '設定' }))).toEqual([])
      expect(kinds(obj({ name: 'ユーザー' }))).toEqual([])
      expect(kinds(obj({ filename: '田中' }))).toEqual([])
    })

    test('zip の値がファイル名・郵便番号の形でないものは検出しない', () => {
      expect(kinds(obj({ zip: 'archive.zip' }))).toEqual([])
      expect(kinds(obj({ zip: '12345' }))).toEqual([])
      expect(kinds(obj({ unzip: '100-0001' }))).toEqual([])
    })

    test('ラベルの無い日付・作成日時は生年月日にしない', () => {
      expect(kinds(obj({ created_at: '2024-04-01' }))).toEqual([])
      expect(kinds(obj({ date: '1990-04-01' }))).toEqual([])
    })

    test('package.json のようなファイルには反応しない', () => {
      const pkg = JSON.stringify(
        { name: '@fuseji/core', version: '0.1.0', main: 'index.js', scripts: { zip: 'zip -r out.zip .' } },
        null,
        2,
      )
      expect(kinds(pkg)).toEqual([])
    })
  })
})
