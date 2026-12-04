// fuseji の検出ロジック。通信もエンジン呼び出しもしない純粋関数だけを置く。
//
// 方針:
// - 判定は normalize() した文字列に対して行う。normalize は 1 文字を 1 文字に
//   置き換えるだけ（長さが変わらない）なので、正規化後の位置はそのまま元テキストの
//   位置として使える。
// - 検出は Finding { kind, start, end, value } の配列で返す。位置は元テキスト上。
// - 重なった検出は、先に評価した（優先度の高い）ルールが勝つ。

export type Kind =
  | 'secret'
  | 'mynumber'
  | 'card'
  | 'account'
  | 'phone'
  | 'postal'
  | 'address'
  | 'email'
  | 'birthday'
  | 'name'

export type Level = 'strong' | 'normal' | 'weak'

export type Finding = {
  kind: Kind
  start: number
  end: number
  /** 正規化後の検出文字列（許可リスト照合・連番の同一判定に使う） */
  value: string
}

/** 優先度順（強い警告 → 通常 → 控えめ）。重なりの解決と質問文の並びに使う */
export const KINDS: readonly Kind[] = [
  'secret',
  'mynumber',
  'card',
  'account',
  'phone',
  'postal',
  'address',
  'email',
  'birthday',
  'name',
]

export const LEVEL: Record<Kind, Level> = {
  secret: 'strong',
  mynumber: 'strong',
  card: 'strong',
  account: 'strong',
  phone: 'normal',
  postal: 'normal',
  address: 'normal',
  email: 'normal',
  birthday: 'normal',
  name: 'weak',
}

/** 質問文に出す名前 */
export const DISPLAY: Record<Kind, string> = {
  secret: 'APIキー・秘密鍵',
  mynumber: 'マイナンバー',
  card: 'クレジットカード番号',
  account: '口座番号',
  phone: '電話番号',
  postal: '郵便番号',
  address: '住所',
  email: 'メール',
  birthday: '生年月日',
  name: '人名（推定）',
}

/** マスク後のラベル `[電話番号_1]` の名前 */
export const MASK_LABEL: Record<Kind, string> = {
  secret: 'APIキー',
  mynumber: 'マイナンバー',
  card: 'カード番号',
  account: '口座番号',
  phone: '電話番号',
  postal: '郵便番号',
  address: '住所',
  email: 'メール',
  birthday: '生年月日',
  name: '氏名',
}

// ---------------------------------------------------------------------------
// 正規化

const DASHES = new Set([
  '‐', // ‐
  '‑', // ‑
  '‒', // ‒
  '–', // –
  '—', // —
  '―', // ―
  '−', // −
  '﹣', // ﹣
  '－', // －
  'ｰ', // ｰ
])

const isDigitLike = (c: string | undefined): boolean =>
  c !== undefined && /[0-9０-９]/.test(c)

/**
 * 全角英数字・全角記号を半角に、各種ハイフン・全角スペースを ASCII に寄せる。
 * どの置換も 1 文字 → 1 文字（UTF-16 の長さが変わらない）なので位置はずれない。
 * 長音「ー」は数字に挟まれているときだけハイフン扱いにする（人名・カタカナ語を壊さない）。
 */
export function normalize(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    const code = c.charCodeAt(0)
    if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0)
    } else if (code === 0x3000) {
      out += ' '
    } else if (DASHES.has(c)) {
      out += '-'
    } else if (c === 'ー' && isDigitLike(text[i - 1]) && isDigitLike(text[i + 1])) {
      out += '-'
    } else {
      out += c
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// チェックサム

/**
 * マイナンバー（個人番号）のチェックディジット検証。
 * 上位 11 桁を右から P1..P11、重み Q = n+1 (n<=6), n-5 (n>=7)。
 * r = Σ P×Q mod 11、検査用数字 = r<=1 ? 0 : 11-r。
 */
export function isValidMyNumber(digits: string): boolean {
  if (!/^\d{12}$/.test(digits)) return false
  let sum = 0
  for (let n = 1; n <= 11; n++) {
    const p = Number(digits[11 - n])
    const q = n <= 6 ? n + 1 : n - 5
    sum += p * q
  }
  const r = sum % 11
  const check = r <= 1 ? 0 : 11 - r
  return check === Number(digits[11])
}

/** Luhn（mod 10）検証 */
export function luhn(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i])
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

/** 発行者番号（IIN）の範囲が主要ブランドのものか。ミリ秒タイムスタンプ等の誤検知を減らす */
function hasCardPrefix(d: string): boolean {
  const n2 = Number(d.slice(0, 2))
  const n3 = Number(d.slice(0, 3))
  const n4 = Number(d.slice(0, 4))
  if (d[0] === '4') return true // Visa
  if (n2 >= 51 && n2 <= 55) return true // Mastercard
  if (n4 >= 2221 && n4 <= 2720) return true // Mastercard 2-series
  if (n2 === 34 || n2 === 37) return true // Amex
  if (n2 === 35) return true // JCB
  if (n2 === 36 || n2 === 38 || n2 === 39 || (n3 >= 300 && n3 <= 305)) return true // Diners
  if (n4 === 6011 || n2 === 65 || (n3 >= 644 && n3 <= 649)) return true // Discover
  if (n2 === 62) return true // UnionPay
  return false
}

// ---------------------------------------------------------------------------
// 辞書

export const PREFECTURES: readonly string[] = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県',
  '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
  '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
  '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県',
]

/** 「さん」「様」などの前に来ても人名ではない語 */
const NAME_STOPWORDS = new Set([
  '皆', 'お客', 'みな', '店員', '医者', '大家', '先生', '社長', '部長', '課長',
  '係長', '会長', '専務', '常務', '担当', '担当者', '運転手', '息子', '娘',
  '上司', '先輩', '後輩', '同僚', '友達', '友人', '彼女', '彼氏', '作者', '著者',
  '利用者', '管理者', '開発者', '業者', '職人', '看護師', '奥', '旦那', '神',
  'ユーザー', 'ユーザ', 'クライアント', 'お客様', 'お世話', '疲れ', 'ご苦労',
  '苦労', '各位', '関係者', '相手', '相手方', '御中', '事務局', '窓口', 'ご担当',
  '貴', '同', '両', '某', '両氏', '各',
])

/** 「様」「氏」「殿」と結んで一語になる直前の文字（仕様・模様・彼氏・御殿 など） */
const SUFFIX_COMPOUND: Record<string, string> = {
  様: '仕模同多異一左文紋有図今両',
  氏: '彼同両某諸',
  殿: '御宮神沈貴湯拝',
  さん: '',
}

// ---------------------------------------------------------------------------
// 個別ルール

type Raw = { kind: Kind; start: number; end: number; value?: string }

const BOUND = '(?<![A-Za-z0-9_])'
const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
  new RegExp(`${BOUND}sk-ant-[A-Za-z0-9_-]{20,}`, 'g'),
  new RegExp(`${BOUND}sk-(?!ant-)(?:proj-|live_|test_)?[A-Za-z0-9_-]{20,}`, 'g'),
  new RegExp(`${BOUND}gh[pousr]_[A-Za-z0-9]{30,}`, 'g'),
  new RegExp(`${BOUND}github_pat_[A-Za-z0-9_]{22,}`, 'g'),
  new RegExp(`${BOUND}(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Z])`, 'g'),
  new RegExp(`${BOUND}xox[abprs]-[A-Za-z0-9-]{10,}`, 'g'),
  new RegExp(`${BOUND}eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}`, 'g'),
]

function* matches(re: RegExp, s: string): Generator<RegExpExecArray> {
  re.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s)) !== null) {
    if (m[0] === '') {
      re.lastIndex++
      continue
    }
    yield m
  }
}

function findSecrets(s: string): Raw[] {
  const out: Raw[] = []
  for (const re of SECRET_PATTERNS) {
    for (const m of matches(re, s)) {
      out.push({ kind: 'secret', start: m.index, end: m.index + m[0].length })
    }
  }
  return out
}

/** 検出位置を含む空白区切りのトークン */
function tokenAround(s: string, start: number, end: number): string {
  let a = start
  let b = end
  while (a > 0 && !/\s/.test(s[a - 1]!)) a--
  while (b < s.length && !/\s/.test(s[b]!)) b++
  return s.slice(a, b)
}

const MYNUMBER_RE = /(?<!\d[- ]?)\d{4}[- ]?\d{4}[- ]?\d{4}(?![- ]?\d)/g

function findMyNumbers(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(MYNUMBER_RE, s)) {
    const digits = m[0].replace(/\D/g, '')
    if (!isValidMyNumber(digits)) continue
    // ARN の中の 12 桁は AWS アカウント ID
    if (/arn:aws/i.test(tokenAround(s, m.index, m.index + m[0].length))) continue
    out.push({ kind: 'mynumber', start: m.index, end: m.index + m[0].length, value: digits })
  }
  return out
}

const CARD_RE = /(?<!\d[- ]?)\d(?:[- ]?\d){12,18}(?![- ]?\d)/g

function findCards(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(CARD_RE, s)) {
    const digits = m[0].replace(/\D/g, '')
    if (digits.length < 13 || digits.length > 19) continue
    if (!hasCardPrefix(digits) || !luhn(digits)) continue
    out.push({ kind: 'card', start: m.index, end: m.index + m[0].length, value: digits })
  }
  return out
}

const ACCOUNT_RE = /(?<![\d-])\d{7}(?![\d-])/g
const ACCOUNT_CONTEXT = /口座|普通|当座|支店/

function findAccounts(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(ACCOUNT_RE, s)) {
    const before = s.slice(Math.max(0, m.index - 20), m.index)
    const after = s.slice(m.index + 7, m.index + 7 + 10)
    if (!ACCOUNT_CONTEXT.test(before) && !ACCOUNT_CONTEXT.test(after)) continue
    out.push({ kind: 'account', start: m.index, end: m.index + 7 })
  }
  return out
}

const PHONE_RE =
  /(?<![\d+\-.])(?:\+81[- ]?(?:\(0\)[- ]?)?[1-9]\d{0,3}[- ]?\d{1,4}[- ]?\d{3,4}|0\d{1,4}[- ]?\(?\d{1,4}\)?[- ]?\d{3,4})(?![\d\-]|\.\d)/g

function findPhones(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(PHONE_RE, s)) {
    const text = m[0]
    let digits = text.replace(/\D/g, '')
    if (text.startsWith('+81')) {
      digits = '0' + digits.slice(2).replace(/^0/, '')
    }
    // 国内番号は 10 桁（固定・0120）か 11 桁（携帯・IP 電話・0800）
    if (digits.length === 11) {
      if (!/^0[5789]0/.test(digits) && !digits.startsWith('0800')) continue
    } else if (digits.length !== 10) {
      continue
    }
    if (/^0[789]0/.test(digits) && digits.length !== 11) continue
    // 区切りが全く無い 10 桁は 0 始まりの ID 等と紛れやすいので、市外局番として妥当なものだけ
    if (!/[-() ]/.test(text) && !text.startsWith('+') && !/^0[1-9]/.test(digits)) continue
    out.push({ kind: 'phone', start: m.index, end: m.index + text.length, value: digits })
  }
  return out
}

// 「郵便番号：」のほか、JSON の `"郵便番号": "…"` のようにキーと値に引用符が付いた形も受ける
const POSTAL_RE = /(〒\s?|郵便番号"?\s*[:：]?\s*"?)(\d{3}-?\d{4})(?![\d-])/g
// JSON・YAML の英語キー（zip / zipcode / zip_code / postal_code / postcode）。キー全体が一致するときだけ
const POSTAL_KEY_RE = /(?<![A-Za-z0-9_])("?(?:zip_?code|zip|postal_?code|post_?code)"?\s*:\s*"?)(\d{3}-?\d{4})(?![\d-])/gi

function findPostals(s: string): Raw[] {
  const out: Raw[] = []
  for (const re of [POSTAL_RE, POSTAL_KEY_RE]) {
    for (const m of matches(re, s)) {
      const start = m.index + m[1]!.length
      out.push({ kind: 'postal', start, end: start + m[2]!.length })
    }
  }
  return out
}

const KANSUJI = '[一二三四五六七八九十〇]+'
const ADDRESS_RE = new RegExp(
  `(?:${PREFECTURES.join('|')})` +
    // 市区町村（郡を挟んでもよい）
    `[^\\s,、。!?「」()]{0,20}?[市区町村]` +
    // 町名など
    `[^\\s,、。!?「」()]{0,20}?` +
    // 番地: 1丁目2番3号 / 1-2-3 / 一丁目 / 123番地
    `(?:(?:\\d+|${KANSUJI})丁目(?:\\s?\\d+(?:番地?|-)?(?:\\s?\\d+号?)?)?|\\d+番地?(?:\\s?\\d+号?)?|\\d+号|\\d+-\\d+(?:-\\d+)?)`,
  'g',
)

function findAddresses(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(ADDRESS_RE, s)) {
    out.push({ kind: 'address', start: m.index, end: m.index + m[0].length })
  }
  return out
}

const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g
const RESERVED_TLD = /\.(?:test|example|invalid|localhost)$/i
const PLACEHOLDER_SLD = /^(?:example|test|sample|dummy)\.(?:com|net|org|jp|co\.jp|ne\.jp|or\.jp)$/i

export function isPlaceholderDomain(domain: string): boolean {
  const d = domain.toLowerCase()
  if (RESERVED_TLD.test(d) || d === 'localhost') return true
  // example.com / test.co.jp と、そのサブドメイン（mail.example.com）
  const parts = d.split('.')
  for (let i = 0; i < parts.length - 1; i++) {
    if (PLACEHOLDER_SLD.test(parts.slice(i).join('.'))) return true
  }
  return false
}

function findEmails(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(EMAIL_RE, s)) {
    let text = m[0]
    // 文末のピリオドなどを含めない
    text = text.replace(/[.-]+$/, '')
    const domain = text.slice(text.indexOf('@') + 1)
    if (!/\.[A-Za-z]{2,}$/.test(domain)) continue
    if (isPlaceholderDomain(domain)) continue
    out.push({ kind: 'email', start: m.index, end: m.index + text.length, value: text.toLowerCase() })
  }
  return out
}

const DATE_RE =
  /(?:(?:19|20)\d{2}\s?[/\-.年]\s?\d{1,2}\s?[/\-.月]\s?\d{1,2}日?|(?:明治|大正|昭和|平成|令和)\s?(?:\d{1,2}|元)\s?年\s?\d{1,2}\s?月\s?\d{1,2}\s?日|(?<![A-Za-z])[MTSHR]\s?\d{1,2}[/.\-]\d{1,2}[/.\-]\d{1,2})/g
const BIRTHDAY_LABEL = /生年月日|誕生日|生まれ|DOB|birth/i

function findBirthdays(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(DATE_RE, s)) {
    const before = s.slice(Math.max(0, m.index - 15), m.index)
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 6)
    if (!BIRTHDAY_LABEL.test(before) && !/^\s?生まれ/.test(after)) continue
    out.push({ kind: 'birthday', start: m.index, end: m.index + m[0].length })
  }
  return out
}

const KANJI = '[\\u4E00-\\u9FFF\\u3400-\\u4DBF々〆ヵヶ]'
const HIRA = '[\\u3041-\\u3096]'
const KATA = '[\\u30A1-\\u30FAー]'
const NAME_SUFFIX_RE = new RegExp(
  // 漢字 2〜6 / 漢字 1〜4 + かな 1〜3（田中みどり）/ カタカナ 2〜6
  `(?:(?<!${KANJI})(${KANJI}{2,6}|${KANJI}{1,4}${HIRA}{1,3})|(?<!${KATA})(${KATA}{2,6}))` +
    `(様(?![々子式相態])|さん|氏(?![名族])|殿(?![下堂様方]))`,
  'g',
)
const JA_CHAR = `(?:${KANJI}|${HIRA}|${KATA})`
// 「氏名：」のほか、JSON の `"氏名": "…"` のようにキーと値に引用符が付いた形も受ける
const NAME_LABEL_RE = new RegExp(
  `(?:氏名|お名前|名前|担当者?|宛名|ご担当)"?\\s*[:：]\\s*"?` +
    `(${JA_CHAR}{2,6}(?: ${JA_CHAR}{1,6})?)`,
  'g',
)
/**
 * JSON の英語キーの人名（"name": "田中太郎" など）。誤検知を抑えるため、
 * キーは引用符で囲まれた人名用のものだけ、値は引用符の中が日本語の文字だけ（姓名の間の空白 1 つまで）のときだけにする。
 */
const NAME_KEY_RE = new RegExp(
  `"(?:name|full_?name|(?:customer|user|contact|person|member|client|staff|employee|applicant|recipient)_?name|` +
    `(?:last|first|family|given|middle)_?name|(?:name_?)?kana|kana_?name)"\\s*:\\s*"` +
    `(${JA_CHAR}{1,8}(?: ${JA_CHAR}{1,8})?)"`,
  'gi',
)
/** 人名用のキーの値に入っていても人名ではない語（「未設定」「ユーザー」など） */
const NAME_VALUE_STOPWORDS = new Set([
  '設定', '未設定', '不明', 'なし', '無し', '未入力', '名無し', '匿名', 'テスト', 'サンプル', 'ダミー',
  'ゲスト', 'デフォルト', '管理者', '一般', '本人', '代理人', '法人', '個人',
])

function isStopName(name: string, suffix: string): boolean {
  if (NAME_STOPWORDS.has(name)) return true
  // 末尾が一般名詞なら弾く（「お客」「担当」で終わる語など）
  for (const w of ['担当', '担当者', '先生', '社長', '部長', '課長', '店員', 'ユーザー', '各位']) {
    if (name.endsWith(w)) return true
  }
  const compound = SUFFIX_COMPOUND[suffix]
  if (compound && compound.includes(name[name.length - 1]!)) return true
  return false
}

function findNames(s: string): Raw[] {
  const out: Raw[] = []
  for (const m of matches(NAME_SUFFIX_RE, s)) {
    const name = m[1] ?? m[2]!
    if (isStopName(name, m[3]!)) continue
    out.push({ kind: 'name', start: m.index, end: m.index + name.length, value: name })
  }
  for (const m of matches(NAME_LABEL_RE, s)) {
    const name = m[1]!
    const start = m.index + m[0].length - name.length
    if (NAME_STOPWORDS.has(name) || NAME_VALUE_STOPWORDS.has(name)) continue
    out.push({ kind: 'name', start, end: start + name.length, value: name.replace(/ /g, '') })
  }
  for (const m of matches(NAME_KEY_RE, s)) {
    const name = m[1]!
    // 末尾の閉じ引用符の直前まで
    const start = m.index + m[0].length - 1 - name.length
    if (NAME_STOPWORDS.has(name) || NAME_VALUE_STOPWORDS.has(name)) continue
    out.push({ kind: 'name', start, end: start + name.length, value: name.replace(/ /g, '') })
  }
  return out
}

const RULES: Record<Kind, (s: string) => Raw[]> = {
  secret: findSecrets,
  mynumber: findMyNumbers,
  card: findCards,
  account: findAccounts,
  phone: findPhones,
  postal: findPostals,
  address: findAddresses,
  email: findEmails,
  birthday: findBirthdays,
  name: findNames,
}

// ---------------------------------------------------------------------------
// 許可リスト

/** 照合用の正規形: 正規化・小文字化し、区切り記号を外し、+81 を 0 に寄せる */
export function canonical(value: string): string {
  let v = normalize(value).trim().toLowerCase()
  if (/^\+?[\d\s\-().]+$/.test(v)) {
    v = v.replace(/[^\d+]/g, '')
    if (v.startsWith('+81')) v = '0' + v.slice(3).replace(/^0/, '')
    v = v.replace(/\+/g, '')
  } else {
    v = v.replace(/\s+/g, '')
  }
  return v
}

export type Allowlist = { values: Set<string>; domains: string[] }

/** 許可リストの文字列群から照合表を作る。`@example.co.jp` の形はドメイン全体を許可 */
export function buildAllowlist(entries: readonly string[]): Allowlist {
  const values = new Set<string>()
  const domains: string[] = []
  for (const raw of entries) {
    if (typeof raw !== 'string') continue
    const e = raw.trim()
    if (e === '') continue
    if (e.startsWith('@')) domains.push(e.slice(1).toLowerCase())
    else values.add(canonical(e))
  }
  return { values, domains }
}

function isAllowed(f: Finding, allow: Allowlist): boolean {
  if (allow.values.has(canonical(f.value))) return true
  if (f.kind === 'email') {
    const domain = f.value.slice(f.value.indexOf('@') + 1)
    return allow.domains.some(d => domain === d || domain.endsWith('.' + d))
  }
  return false
}

// ---------------------------------------------------------------------------
// 公開 API

export type DetectOptions = {
  allow?: Allowlist
  /** 検出しない種類 */
  disabled?: readonly Kind[]
}

/** テキストから検出結果を返す（元テキスト上の位置、出現順） */
export function detect(text: string, options: DetectOptions = {}): Finding[] {
  const s = normalize(text)
  const disabled = new Set(options.disabled ?? [])
  const taken: Finding[] = []
  const overlaps = (a: { start: number; end: number }) =>
    taken.some(b => a.start < b.end && b.start < a.end)

  for (const kind of KINDS) {
    if (disabled.has(kind)) continue
    const raws = RULES[kind](s).sort((a, b) => a.start - b.start || b.end - a.end)
    for (const r of raws) {
      if (overlaps(r)) continue
      const f: Finding = {
        kind: r.kind,
        start: r.start,
        end: r.end,
        value: r.value ?? s.slice(r.start, r.end),
      }
      if (options.allow && isAllowed(f, options.allow)) continue
      taken.push(f)
    }
  }
  return taken.sort((a, b) => a.start - b.start)
}

/** 種類ごとの件数（同じ値の重複も 1 件ずつ数える） */
export function countByKind(findings: readonly Finding[]): Map<Kind, number> {
  const counts = new Map<Kind, number>()
  for (const kind of KINDS) {
    const n = findings.filter(f => f.kind === kind).length
    if (n > 0) counts.set(kind, n)
  }
  return counts
}

/** 「マイナンバー1件・電話番号2件」の形。元の値は含めない */
export function summarize(findings: readonly Finding[]): string {
  return [...countByKind(findings)]
    .map(([kind, n]) => `${DISPLAY[kind]}${n}件`)
    .join('・')
}

export function hasStrong(findings: readonly Finding[]): boolean {
  return findings.some(f => LEVEL[f.kind] === 'strong')
}

/** 検出箇所に振ったラベル。同じ種類・同じ値なら同じ `label` になる */
export type Labeled = Finding & { label: string }

/**
 * 検出箇所に `[電話番号_1]` のような連番ラベルを振る（出現順）。
 * 同じ値には同じ番号を振る（文中で同一人物・同一番号だと分かるように）。
 * 重なった検出は先のものだけを残す。
 */
export function label(findings: readonly Finding[]): Labeled[] {
  const sorted = [...findings].sort((a, b) => a.start - b.start)
  const numbers = new Map<string, number>()
  const nextNumber = new Map<Kind, number>()
  const out: Labeled[] = []
  let pos = 0
  for (const f of sorted) {
    if (f.start < pos) continue
    const key = `${f.kind}\u0000${canonical(f.value)}`
    let n = numbers.get(key)
    if (n === undefined) {
      n = (nextNumber.get(f.kind) ?? 0) + 1
      nextNumber.set(f.kind, n)
      numbers.set(key, n)
    }
    out.push({ ...f, label: `[${MASK_LABEL[f.kind]}_${n}]` })
    pos = f.end
  }
  return out
}

/**
 * 検出箇所を連番ラベルに置き換える。
 * `keep` に含まれるラベルはそのまま残す（番号は全体で振ったものを保つので、
 * 一部を残しても他のラベルの番号はずれない）。
 */
export function mask(
  text: string,
  findings: readonly Finding[],
  keep: ReadonlySet<string> = new Set(),
): string {
  let out = ''
  let pos = 0
  for (const f of label(findings)) {
    if (keep.has(f.label)) continue
    // JSON の引用符の無い値（数値）なら、引用符付きにして JSON として読めるままにする
    const replacement = isBareJsonValue(text, f.start, f.end) ? `"${f.label}"` : f.label
    out += text.slice(pos, f.start) + replacement
    pos = f.end
  }
  return out + text.slice(pos)
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r'

/** 位置 i から前へ空白を飛ばした位置 */
function skipSpaceBack(text: string, i: number): number {
  while (i > 0 && isSpace(text[i - 1])) i--
  return i
}

/** JSON の配列の中か：直前を `,` で区切られた値（数値・文字列・true/false/null）を遡って `[` に着けば真 */
function insideJsonArray(text: string, i: number): boolean {
  const limit = Math.max(0, i - 10_000)
  for (;;) {
    i = skipSpaceBack(text, i)
    if (i <= limit) return false
    const c = text[i - 1]
    if (c === '[') return true
    if (c !== ',') return false
    i = skipSpaceBack(text, i - 1)
    if (text[i - 1] === '"') {
      // 文字列の値：同じ行の中で、エスケープされていない開き引用符まで戻る
      let j = i - 2
      while (j >= limit && !(text[j] === '"' && text[j - 1] !== '\\')) {
        if (text[j] === '\n') return false
        j--
      }
      if (j < limit) return false
      i = j
    } else {
      const start = i
      while (i > limit && /[0-9A-Za-z.+-]/.test(text[i - 1]!)) i--
      const token = text.slice(i, start)
      if (!/^(?:-?\d[\d.eE+-]*|true|false|null)$/.test(token)) return false
    }
  }
}

/**
 * [start, end) が JSON の引用符の無い値の位置か。
 * 直後（空白を除く）が `,` `}` `]` のいずれかで、直前が `"key":`（キーは引用符付き）か、配列の要素であること。
 * CSV（`1,123456789018,…`）・文章（`電話: 090…`）・YAML（`tel: 090…`）には当たらない。
 */
export function isBareJsonValue(text: string, start: number, end: number): boolean {
  let j = end
  while (j < text.length && isSpace(text[j])) j++
  if (j >= text.length || !',}]'.includes(text[j]!)) return false
  const i = skipSpaceBack(text, start)
  const before = text[i - 1]
  if (before === ':') return text[skipSpaceBack(text, i - 1) - 1] === '"'
  if (before === '[' || before === ',') return insideJsonArray(text, start)
  return false
}

/**
 * 元の値を出さずに形だけ伝える文字列。区切り記号は残し、英数字・かな漢字は「•」にする。
 * 秘密情報は先頭 4 文字（キーの種類が分かる程度）、マイナンバー・カード・口座は末尾 2 桁だけ、
 * その他は長さ 8 以上なら先頭 2・末尾 2、それ未満なら先頭 1 文字を残す。
 * 最大 24 文字に切り詰める。
 */
export function obscure(kind: Kind, value: string): string {
  const chars = [...value.replace(/\s+/g, ' ')]
  const isBody = (c: string) => /[\p{L}\p{N}]/u.test(c)
  const bodyIdx = chars.flatMap((c, i) => (isBody(c) ? [i] : []))
  const show = new Set<number>()
  if (kind === 'secret') {
    chars.slice(0, 4).forEach((_, i) => show.add(i))
  } else if (LEVEL[kind] === 'strong') {
    for (const i of bodyIdx.slice(-2)) show.add(i)
  } else if (bodyIdx.length >= 8) {
    for (const i of [...bodyIdx.slice(0, 2), ...bodyIdx.slice(-2)]) show.add(i)
  } else if (bodyIdx.length > 0) {
    show.add(bodyIdx[0]!)
  }
  let out = chars.map((c, i) => (show.has(i) || !isBody(c) ? c : '•')).join('')
  if (kind === 'secret' && chars.length > 4) out = out.slice(0, 4) + '••••…'
  return [...out].length > 24 ? [...out].slice(0, 24).join('') + '…' : out
}

export type Preview = {
  /** 直前の文脈（他の検出箇所はラベルに置き換え済み） */
  before: string
  /** この検出箇所のラベル */
  label: string
  /** 直後の文脈（他の検出箇所はラベルに置き換え済み） */
  after: string
  /** 先頭・末尾が省略されているか */
  clippedStart: boolean
  clippedEnd: boolean
}

/**
 * 検出箇所ごとの前後の文脈付きプレビュー。文脈に含まれる他の検出箇所もラベルに置き換えるので、
 * プレビューに元の値が出ることはない。`radius` は前後に何文字出すか。
 */
export function previews(text: string, findings: readonly Finding[], radius = 16): Preview[] {
  const labeled = label(findings)
  // マスク後のテキストと、各ラベルのマスク後の位置
  let masked = ''
  let pos = 0
  const spans: { start: number; end: number }[] = []
  for (const f of labeled) {
    masked += text.slice(pos, f.start)
    spans.push({ start: masked.length, end: masked.length + f.label.length })
    masked += f.label
    pos = f.end
  }
  masked += text.slice(pos)
  return labeled.map((f, i) => {
    const { start, end } = spans[i]!
    const a = Math.max(0, start - radius)
    const b = Math.min(masked.length, end + radius)
    return {
      before: masked.slice(a, start),
      label: f.label,
      after: masked.slice(end, b),
      clippedStart: a > 0,
      clippedEnd: b < masked.length,
    }
  })
}

// ---------------------------------------------------------------------------
// バイパス

export const BYPASS_TAG = '[allow-pii]'
const BYPASS_RE = /^\s*\[allow-pii\]\s*/i

/** 先頭に `[allow-pii]` があれば外した本文を返す。無ければ null */
export function stripBypass(text: string): string | null {
  const m = BYPASS_RE.exec(text)
  return m ? text.slice(m[0].length) : null
}
