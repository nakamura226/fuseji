import type { EngineInterface, Register } from 'claude-code'

import { kindChoices, parseKindAnswer } from './choices'
import {
  type Kind,
  KINDS,
  buildAllowlist,
  countByKind,
  detect,
  hasStrong,
  label,
  mask,
  stripBypass,
  summarize,
} from './detect'

export const CHOICE_MASK = 'マスクして送信'
export const CHOICE_PICK = '種類を選んでマスク'
export const CHOICE_SEND = 'そのまま送信'
export const CHOICE_CANCEL = 'キャンセル'
export const PICK_QUESTION = '選ばなかった種類はそのまま送信します。どの種類をマスクしますか?'
export const DROP_REASON = '個人情報の可能性があるため送信を止めました'

/** 人が打ったのではない（自動で届く）プロンプトは検査しない。誰も答えられず止まってしまうため */
const AUTOMATED_ORIGINS = new Set([
  'task-notification',
  'scheduled-trigger',
  'peer',
  'peer-send-message',
  'projects-relay',
  'coordinator',
  'observer',
  'observer-activity',
  'plugin',
])

type UserFile = { allow?: unknown; disable?: unknown }

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

/** ~/.claude/fuseji.json（CLAUDE_CONFIG_DIR があればその下）を読む。無ければ空 */
async function readUserFile($: EngineInterface): Promise<UserFile> {
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? (home ? `${home}/.claude` : undefined)
  if (!dir) return {}
  const path = `${dir.replace(/[\\/]+$/, '')}/fuseji.json`
  if (!(await $.fs.exists(path))) return {}
  try {
    const parsed: unknown = JSON.parse(await $.fs.read(path))
    return parsed !== null && typeof parsed === 'object' ? (parsed as UserFile) : {}
  } catch {
    $.ui.log(`fuseji: ${path} を JSON として読めませんでした（許可リストは無視します）`)
    return {}
  }
}

export const register: Register = (on, options) => {
  const configured = strings(options.allowlist)

  on('prompt.submit', async ($, e, next) => {
    // スラッシュコマンドと、人が打っていない自動プロンプトは対象外
    if (e.command) return next(e)
    // origin は型上必須だが、無い場合は人の入力として検査する
    const origin: string | undefined = e.origin?.kind
    if (origin !== undefined && AUTOMATED_ORIGINS.has(origin)) return next(e)

    const bypassed = stripBypass(e.text)
    if (bypassed !== null) return next({ ...e, text: bypassed })

    const file = await readUserFile($)
    const allow = buildAllowlist([...configured, ...strings(file.allow)])
    const disabled = strings(file.disable).filter((k): k is Kind =>
      (KINDS as readonly string[]).includes(k),
    )

    const findings = detect(e.text, { allow, disabled })
    if (findings.length === 0) return next(e)

    const question = `送信前の確認：${summarize(findings)}が含まれている可能性があります。どうしますか?`

    // 検出が 2 種類以上のときだけ「種類を選んでマスク」を出す（1 種類なら「マスクして送信」と同じ）
    const pickable = countByKind(findings).size >= 2
    const header = hasStrong(findings) ? '機密情報' : '個人情報'

    let answer: string
    try {
      answer = await $.ui.ask(question, {
        options: pickable
          ? [CHOICE_MASK, CHOICE_PICK, CHOICE_SEND, CHOICE_CANCEL]
          : [CHOICE_MASK, CHOICE_SEND, CHOICE_CANCEL],
        header,
      })
    } catch {
      // ダイアログを閉じた、または claude -p などで誰も答えられない
      return { drop: DROP_REASON }
    }

    if (answer === CHOICE_MASK) return next({ ...e, text: mask(e.text, findings) })
    if (answer === CHOICE_SEND) return next(e)
    if (answer !== CHOICE_PICK || !pickable) {
      // キャンセル、または「Other」に何か打たれた
      return { drop: DROP_REASON }
    }

    // 2 問目：マスクする種類を選ぶ（複数選択）
    const choices = kindChoices(findings)
    let picked: Set<Kind> | null
    try {
      picked = parseKindAnswer(
        await $.ui.ask(PICK_QUESTION, { options: choices.map(c => c.label), header, multiSelect: true }),
        choices,
      )
    } catch {
      return { drop: DROP_REASON }
    }
    if (picked === null) return { drop: DROP_REASON }
    const masked = picked
    // 選ばなかった種類のラベルは残す（番号は全体で振ったものを保つ）
    const keep = new Set(label(findings).filter(f => !masked.has(f.kind)).map(f => f.label))
    return next({ ...e, text: mask(e.text, findings, keep) })
  }).catch(($, e, next) => (next.called ? next(e) : { drop: DROP_REASON }))
}
