// サイトごとの挿入方法。サイトの更新で入らなくなったら、ここだけを直す。
//
// どのアダプタも「挿入できたか」を中身の変化で確かめ、入らなければ次の方法を試す。
// すべて失敗したら false を返し、呼び出し側がユーザーに知らせる（黙って捨てない）。

import type { SiteId } from '../shared/settings'
import {
  type Editable,
  type Payload,
  type SavedSelection,
  contentOf,
  insertBySetRangeText,
  insertTextCommand,
  isTextControl,
  nextFrame,
  refirePaste,
  restoreSelection,
} from './editable'

/** これより長い文は textarea に execCommand ではなく setRangeText で入れる（undo 履歴には残らない） */
const LARGE_TEXT = 20_000

export type InsertContext = {
  el: Editable
  selection: SavedSelection
  payload: Payload
  /** 送り直す paste イベントに印を付ける（自分の検査を二重にかけないため） */
  markRefire: (ev: Event) => void
}

type Strategy = (ctx: InsertContext) => boolean | void

export type SiteAdapter = {
  id: SiteId | 'generic'
  /** contenteditable のときに試す順番 */
  richStrategies: readonly Strategy[]
}

const viaPasteEvent: Strategy = ctx => refirePaste(ctx.el, ctx.payload, ctx.markRefire)
const viaInsertText: Strategy = ctx => insertTextCommand(ctx.el, ctx.payload.text)

/**
 * claude.ai：入力欄は ProseMirror の contenteditable。
 * ProseMirror は paste イベントの clipboardData を読んで自分のトランザクションで挿入するため、
 * 合成 paste を送り直すのが確実（改行も段落として入る）。execCommand は予備。
 */
const claude: SiteAdapter = { id: 'claude', richStrategies: [viaPasteEvent, viaInsertText] }

/** chatgpt.com：入力欄（#prompt-textarea）は ProseMirror の contenteditable。claude.ai と同じ */
const chatgpt: SiteAdapter = { id: 'chatgpt', richStrategies: [viaPasteEvent, viaInsertText] }

/** gemini.google.com：入力欄は Quill（.ql-editor）。Quill も paste イベントを自分で処理する */
const gemini: SiteAdapter = { id: 'gemini', richStrategies: [viaPasteEvent, viaInsertText] }

/** その他（素の contenteditable）。合成 paste を誰も処理しなければ execCommand で入れる */
const generic: SiteAdapter = { id: 'generic', richStrategies: [viaPasteEvent, viaInsertText] }

const ADAPTERS: Record<SiteId, SiteAdapter> = { claude, chatgpt, gemini }

export function adapterFor(site: SiteId | undefined): SiteAdapter {
  return site ? ADAPTERS[site] : generic
}

/** 選んだ内容を元のカーソル位置に挿入する。入ったら true */
export async function insert(adapter: SiteAdapter, ctx: InsertContext): Promise<boolean> {
  const { el } = ctx
  if (!el.isConnected) return false
  const before = contentOf(el)

  if (isTextControl(el)) {
    // textarea / input は合成 paste では入らない（ブラウザが既定動作をしない）
    restoreSelection(el, ctx.selection)
    // execCommand('insertText') は長い文で極端に遅くなる（数十万文字で数十秒）ので、大きいときは直接書き換える
    if (ctx.payload.text.length <= LARGE_TEXT && insertTextCommand(el, ctx.payload.text) && contentOf(el) !== before) {
      return true
    }
    restoreSelection(el, ctx.selection)
    insertBySetRangeText(el, ctx.payload.text)
    return contentOf(el) !== before
  }

  for (const strategy of adapter.richStrategies) {
    restoreSelection(el, ctx.selection)
    // エディタが選択範囲の変化（selectionchange）を読み終えるのを待つ
    await nextFrame()
    try {
      strategy(ctx)
    } catch {
      continue
    }
    await nextFrame()
    if (contentOf(el) !== before) return true
  }
  return false
}
