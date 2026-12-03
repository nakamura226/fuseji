// 確認ダイアログ。Shadow DOM（closed）の中に描画し、サイトの CSS と互いに干渉しないようにする。
// クリップボード由来の文字列は必ず textContent で入れる（HTML として解釈させない）。
// 元の値は表示しない：文脈プレビューは伏せ字ラベルに置き換えた文、値は obscure() でぼかした形だけ。

import {
  DISPLAY,
  type Finding,
  KINDS,
  type Kind,
  LEVEL,
  type Level,
  label as labelFindings,
  obscure,
  previews,
  summarize,
} from '@fuseji/core'

import { DIALOG_CSS } from './dialog-css'

export const TEXT = {
  mask: '伏せ字にして貼り付け',
  plain: 'そのまま貼り付け',
  cancel: 'キャンセル',
  keep: 'この項目は伏せない',
} as const

export type Choice =
  | { action: 'mask'; keep: Set<string> }
  | { action: 'plain' }
  | { action: 'cancel' }

const LEVEL_TEXT: Record<Level, string> = { strong: '強', normal: '中', weak: '弱' }

/** ダイアログが開いている間、ページ側へキー入力を漏らさないためのホスト要素 */
let openHost: HTMLElement | null = null

export function isDialogOpen(): boolean {
  return openHost !== null
}

type Button = { id: string; text: string; hint?: string; primary?: boolean; danger?: boolean }

type Frame = {
  root: ShadowRoot
  panel: HTMLElement
  body: HTMLElement
  close: () => void
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** オーバーレイと枠を作る。Esc・Enter・Tab はここで捕まえ、ページには渡さない */
function frame(
  title: string,
  tone: 'strong' | 'normal' | 'error',
  buttons: readonly Button[],
  onKey: (key: 'Escape' | 'Enter', active: Element | null) => void,
  onButton: (id: string) => void,
): Frame {
  const host = document.createElement('fuseji-dialog')
  host.setAttribute('style', 'all: initial; position: fixed; inset: 0; z-index: 2147483647;')
  const root = host.attachShadow({ mode: 'closed' })
  const style = el('style')
  style.textContent = DIALOG_CSS
  root.append(style)

  const overlay = el('div', 'overlay')
  const panel = el('div', `panel tone-${tone}`)
  panel.setAttribute('role', 'alertdialog')
  panel.setAttribute('aria-modal', 'true')
  panel.setAttribute('aria-labelledby', 'fuseji-title')
  panel.setAttribute('aria-describedby', 'fuseji-desc')

  const head = el('div', 'head')
  const badge = el('span', 'brand', 'fuseji')
  const h = el('h2', 'title', title)
  h.id = 'fuseji-title'
  head.append(badge, h)

  const body = el('div', 'body')
  const foot = el('div', 'foot')
  const note = el('p', 'note', 'この確認は端末内だけで行われ、内容はどこにも送信されません')
  const actions = el('div', 'actions')
  for (const b of buttons) {
    const btn = el('button', `btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`)
    btn.type = 'button'
    btn.dataset.id = b.id
    btn.append(el('span', '', b.text))
    if (b.hint) btn.append(el('kbd', '', b.hint))
    btn.addEventListener('click', () => onButton(b.id))
    actions.append(btn)
  }
  foot.append(note, actions)
  panel.append(head, body, foot)
  overlay.append(panel)
  root.append(overlay)

  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.composedPath().includes(host)) {
      // ダイアログの外（ページ側）にフォーカスが戻っていたら取り戻す
      e.preventDefault()
      e.stopImmediatePropagation()
      ;(root.querySelector('button.primary') as HTMLElement | null)?.focus()
      return
    }
    e.stopImmediatePropagation()
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      onKey('Escape', root.activeElement)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      onKey('Enter', root.activeElement)
    } else if (e.key === 'Tab') {
      // フォーカスをダイアログの中に閉じ込める
      const items = [...root.querySelectorAll<HTMLElement>('button, input')]
      if (items.length === 0) return
      const i = items.indexOf(root.activeElement as HTMLElement)
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
      e.preventDefault()
      items[next]!.focus()
    }
  }
  const swallow = (e: KeyboardEvent) => {
    if (e.composedPath().includes(host)) e.stopImmediatePropagation()
  }
  // content script は document_start で先に登録しているので、capture のこのリスナーが最初に動く
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', swallow, true)
  window.addEventListener('keypress', swallow, true)

  const previouslyOpen = openHost
  openHost = host
  document.documentElement.append(host)

  const close = () => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', swallow, true)
    window.removeEventListener('keypress', swallow, true)
    host.remove()
    openHost = previouslyOpen
  }
  return { root, panel, body, close }
}

function focusPrimary(root: ShadowRoot): void {
  ;(root.querySelector('button.primary') as HTMLElement | null)?.focus({ preventScroll: true })
}

/** 改行やタブを記号にして 1 行で見せる */
const oneLine = (s: string) => s.replace(/\r?\n/g, '⏎').replace(/\t/g, '⇥')

type Item = {
  label: string
  kind: Kind
  hint: string
  count: number
  contexts: { before: string; after: string; clippedStart: boolean; clippedEnd: boolean }[]
}

function groupItems(text: string, findings: readonly Finding[]): Item[] {
  const labeled = labelFindings(findings)
  const ps = previews(text, findings)
  const items = new Map<string, Item>()
  labeled.forEach((f, i) => {
    const p = ps[i]!
    let item = items.get(f.label)
    if (!item) {
      item = {
        label: f.label,
        kind: f.kind,
        hint: obscure(f.kind, text.slice(f.start, f.end)),
        count: 0,
        contexts: [],
      }
      items.set(f.label, item)
    }
    item.count++
    if (item.contexts.length < 2) item.contexts.push(p)
  })
  // 強い警告から順に（同じ種類の中は出現順）
  return [...items.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))
}

/** 検出結果の確認ダイアログ。選んだ内容で resolve する（例外は投げない設計だが、呼び出し側でも捕まえる） */
export function askFindings(text: string, findings: readonly Finding[]): Promise<Choice> {
  const strong = findings.some(f => LEVEL[f.kind] === 'strong')
  const items = groupItems(text, findings)
  const keep = new Set<string>()

  return new Promise<Choice>(resolve => {
    const done = (c: Choice) => {
      f.close()
      resolve(c)
    }
    const f = frame(
      strong ? '機密情報が含まれています' : '個人情報が含まれている可能性があります',
      strong ? 'strong' : 'normal',
      [
        { id: 'cancel', text: TEXT.cancel, hint: 'Esc' },
        { id: 'plain', text: TEXT.plain },
        { id: 'mask', text: TEXT.mask, hint: 'Enter', primary: true },
      ],
      (key, active) => {
        if (key === 'Escape') return done({ action: 'cancel' })
        // フォーカスがボタンにあればそのボタン、それ以外（チェックボックスなど）は伏せ字にして貼り付け
        const id = active instanceof HTMLButtonElement ? active.dataset.id : 'mask'
        onButton(id ?? 'mask')
      },
      id => onButton(id),
    )
    function onButton(id: string) {
      if (id === 'cancel') done({ action: 'cancel' })
      else if (id === 'plain') done({ action: 'plain' })
      else done({ action: 'mask', keep: new Set(keep) })
    }

    const desc = el('p', 'desc', `貼り付けようとしたテキストに ${summarize(findings)} が見つかりました。`)
    desc.id = 'fuseji-desc'
    f.body.append(desc)

    const list = el('ul', 'items')
    for (const item of items) {
      const li = el('li', `item level-${LEVEL[item.kind]}`)
      li.dataset.label = item.label

      const row = el('div', 'row')
      const lv = el('span', 'level', LEVEL_TEXT[LEVEL[item.kind]])
      lv.title = { strong: '強い警告', normal: '通常の警告', weak: '控えめな警告（推定）' }[LEVEL[item.kind]]
      const kind = el('span', 'kind', DISPLAY[item.kind])
      const hint = el('span', 'hint', item.hint)
      hint.title = '元の値の形（大半を伏せています）'
      const count = el('span', 'count', item.count > 1 ? `${item.count}箇所` : '')
      const toggle = el('label', 'keep')
      const cb = el('input')
      cb.type = 'checkbox'
      cb.setAttribute('aria-label', `${item.label} ${TEXT.keep}`)
      toggle.append(cb, el('span', '', TEXT.keep))
      row.append(lv, kind, hint, count, toggle)
      li.append(row)

      for (const c of item.contexts) {
        const ctx = el('div', 'ctx')
        ctx.append(
          el('span', 'ctx-text', (c.clippedStart ? '…' : '') + oneLine(c.before)),
          el('mark', 'ctx-mark', item.label),
          el('span', 'ctx-text', oneLine(c.after) + (c.clippedEnd ? '…' : '')),
        )
        li.append(ctx)
      }

      cb.addEventListener('change', () => {
        if (cb.checked) keep.add(item.label)
        else keep.delete(item.label)
        li.classList.toggle('kept', cb.checked)
        for (const m of li.querySelectorAll('mark')) m.textContent = cb.checked ? item.hint : item.label
      })
      list.append(li)
    }
    f.body.append(list)
    focusPrimary(f.root)
  })
}

/**
 * 想定外のエラーのときの警告。黙って素通りさせず、ユーザーに選ばせる。
 * `canPastePlain` が false なら（元のテキストを取り出せていない）キャンセルだけを出す。
 */
export function askOnError(canPastePlain: boolean): Promise<'plain' | 'cancel'> {
  return new Promise(resolve => {
    const done = (c: 'plain' | 'cancel') => {
      f.close()
      resolve(c)
    }
    const buttons: Button[] = [{ id: 'cancel', text: TEXT.cancel, hint: 'Esc / Enter', primary: true }]
    if (canPastePlain) buttons.push({ id: 'plain', text: TEXT.plain, danger: true })
    const f = frame(
      '貼り付ける内容を確認できませんでした',
      'error',
      buttons,
      (key, active) => {
        if (key === 'Enter' && active instanceof HTMLButtonElement && active.dataset.id === 'plain') done('plain')
        else done('cancel')
      },
      id => done(id === 'plain' ? 'plain' : 'cancel'),
    )
    const p = el(
      'p',
      'desc',
      '検査中に想定外のエラーが起きたため、個人情報が含まれているか確認できていません。' +
        (canPastePlain ? '内容に問題がないと分かっている場合だけ「そのまま貼り付け」を選んでください。' : ''),
    )
    p.id = 'fuseji-desc'
    f.body.append(p)
    focusPrimary(f.root)
  })
}

/** 入力欄に挿入できなかったときの案内。コピーを選べば選んだ内容をクリップボードに入れる */
export function askInsertFailed(): Promise<'copy' | 'close'> {
  return new Promise(resolve => {
    const done = (c: 'copy' | 'close') => {
      f.close()
      resolve(c)
    }
    const f = frame(
      '入力欄に挿入できませんでした',
      'error',
      [
        { id: 'close', text: '閉じる', hint: 'Esc' },
        { id: 'copy', text: 'コピーして閉じる', hint: 'Enter', primary: true },
      ],
      (key, active) => {
        if (key === 'Escape') return done('close')
        done(active instanceof HTMLButtonElement && active.dataset.id === 'close' ? 'close' : 'copy')
      },
      id => done(id === 'copy' ? 'copy' : 'close'),
    )
    const p = el(
      'p',
      'desc',
      'このサイトの入力欄に自動で挿入できませんでした（サイトの更新で入力欄の仕組みが変わった可能性があります）。' +
        '「コピーして閉じる」で選んだ内容をクリップボードに入れ、もう一度貼り付けてください。',
    )
    p.id = 'fuseji-desc'
    f.body.append(p)
    focusPrimary(f.root)
  })
}
