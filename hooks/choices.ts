// 「種類を選んでマスク」の 2 問目の選択肢を組み立てる純粋関数。
// $.ui.ask の選択肢は 2〜4 個なので、検出した種類が多いときはまとめる。

import { DISPLAY, type Finding, type Kind, LEVEL, countByKind } from './detect'

export type KindChoice = { label: string; kinds: Kind[] }

/** 選択肢の上限（AskUserQuestion の仕様） */
export const MAX_CHOICES = 4

const labelOf = (kinds: readonly Kind[], counts: ReadonlyMap<Kind, number>): string =>
  kinds.map(k => `${DISPLAY[k]}${counts.get(k)}件`).join('・')

/**
 * 検出した種類ごとの選択肢（優先度順）。4 種類を超えるときは、
 * まず強い警告（マイナンバー・カード・API キー・口座）を 1 つにまとめ、
 * それでも超える分は最後の選択肢にまとめる。
 * ラベルに ASCII のカンマは含まない（複数選択の答えがカンマ区切りで返るため）。
 */
export function kindChoices(findings: readonly Finding[]): KindChoice[] {
  const counts = countByKind(findings)
  let groups: Kind[][] = [...counts.keys()].map(k => [k])
  if (groups.length > MAX_CHOICES) {
    const strong = groups.flat().filter(k => LEVEL[k] === 'strong')
    const rest = groups.flat().filter(k => LEVEL[k] !== 'strong')
    groups = [...(strong.length > 0 ? [strong] : []), ...rest.map(k => [k])]
  }
  if (groups.length > MAX_CHOICES) {
    groups = [...groups.slice(0, MAX_CHOICES - 1), groups.slice(MAX_CHOICES - 1).flat()]
  }
  return groups.map(kinds => ({
    label: kinds.length > 1 && kinds.every(k => LEVEL[k] === 'strong') ? `機密情報（${labelOf(kinds, counts)}）` : labelOf(kinds, counts),
    kinds,
  }))
}

/**
 * 複数選択の答え（カンマ区切り）から、選ばれた種類を返す。
 * 選択肢に無い文字列（「Other」に打たれた文など）が混じっていたら null（安全側で送信を止める）。
 */
export function parseKindAnswer(answer: string, choices: readonly KindChoice[]): Set<Kind> | null {
  const parts = answer
    .split(',')
    .map(s => s.trim())
    .filter(s => s !== '')
  if (parts.length === 0) return null
  const picked = new Set<Kind>()
  for (const p of parts) {
    const c = choices.find(c => c.label === p)
    if (!c) return null
    for (const k of c.kinds) picked.add(k)
  }
  return picked
}
