// content script の入口。対象サイト（manifest の matches）でだけ、document_start で読み込まれる。
//
// 流れ:
// 1. paste を window の capture フェーズで受ける（ページのどのリスナーよりも先）
// 2. text/plain を @fuseji/core で検査する
// 3. 検出なし → 何もしない（ブラウザ標準の貼り付けのまま）
// 4. 検出あり → 貼り付けを止めてダイアログを出し、選んだ内容を元のカーソル位置に挿入する
// 5. 想定外のエラー → 素通りさせず、警告ダイアログでユーザーに選ばせる
//
// 通信はしない。fetch・XMLHttpRequest・外部スクリプトは使わない（scripts/check-no-network.mjs で検査）。

import { buildAllowlist, detect, mask, type Finding } from '@fuseji/core'

import {
  type Settings,
  defaultSettings,
  disabledKinds,
  loadSettings,
  siteForHost,
  watchSettings,
} from '../shared/settings'
import { adapterFor, insert } from './adapters'
import { askFindings, askInsertFailed, askOnError, isDialogOpen } from './dialog'
import { type Editable, type Payload, editableFromEvent, restoreSelection, saveSelection } from './editable'

const site = siteForHost(location.hostname)
const adapter = adapterFor(site?.id)

// 設定は貼り付けの瞬間に同期的に必要なので、読み込んでおいて手元に持つ。
// 読み込み前（ページを開いた直後）は既定値＝すべて有効で検査する。
let settings: Settings = defaultSettings()
let allow = buildAllowlist([])
const apply = (s: Settings) => {
  settings = s
  allow = buildAllowlist(s.allow)
}
loadSettings().then(apply, () => {
  /* 読めなければ既定値（すべて有効）のまま */
})
watchSettings(apply)

/** 自分が送り直した paste イベント。二重に検査しない */
const refired = new WeakSet<Event>()
const markRefire = (ev: Event) => {
  refired.add(ev)
}

/** 「コピーして閉じる」で入れたテキスト。次に同じものが貼られたら確認済みとして通す */
let copiedOnce: string | null = null

type Clip = { text: string; html: string; files: File[] }

function readClipboard(e: ClipboardEvent): Clip {
  const dt = e.clipboardData
  if (!dt) return { text: '', html: '', files: [] }
  return { text: dt.getData('text/plain'), html: dt.getData('text/html'), files: [...dt.files] }
}

function stop(e: Event): void {
  e.preventDefault()
  e.stopImmediatePropagation()
}

function onPaste(e: ClipboardEvent): void {
  if (refired.has(e)) return
  if (site && !settings.sites[site.id]) return

  let el: Editable | null = null
  let clip: Clip | null = null
  let findings: Finding[]
  try {
    el = editableFromEvent(e)
    if (!el) return
    if (isDialogOpen()) {
      // 確認中に別の貼り付けが来たら、それは止める（確認をすり抜けさせない）
      stop(e)
      return
    }
    clip = readClipboard(e)
    const { text } = clip
    if (text === '' || text.length < settings.minLength) return
    if (copiedOnce !== null && text === copiedOnce) {
      copiedOnce = null
      return
    }
    findings = detect(text, { allow, disabled: disabledKinds(settings) })
    if (findings.length === 0) return
  } catch (err) {
    // 検査が壊れていても素通りさせない
    stop(e)
    void handleError(err, el, clip)
    return
  }

  stop(e)
  void decide(el, clip, findings)
}

async function decide(el: Editable, clip: Clip, findings: Finding[]): Promise<void> {
  try {
    const selection = saveSelection(el)
    const choice = await askFindings(clip.text, findings)
    if (choice.action === 'cancel') {
      restoreSelection(el, selection)
      return
    }
    const payload: Payload =
      choice.action === 'mask'
        ? // 伏せ字にするときは元の HTML を渡さない（HTML 側には元の値が残っているため）
          { text: mask(clip.text, findings, choice.keep), files: clip.files }
        : { text: clip.text, html: clip.html || undefined, files: clip.files }
    await insertOrOffer(el, selection, payload)
  } catch (err) {
    await handleError(err, el, clip)
  }
}

async function insertOrOffer(
  el: Editable,
  selection: ReturnType<typeof saveSelection>,
  payload: Payload,
): Promise<void> {
  const ok = await insert(adapter, { el, selection, payload, markRefire })
  if (ok) return
  if ((await askInsertFailed()) === 'copy') {
    copiedOnce = payload.text
    await navigator.clipboard.writeText(payload.text)
  }
  restoreSelection(el, selection)
}

async function handleError(err: unknown, el: Editable | null, clip: Clip | null): Promise<void> {
  // エラーの中身（貼り付けた値を含むかもしれない）は出さない。開発者向けに種類だけ残す
  console.warn('fuseji: 貼り付けの検査でエラーが起きました', err instanceof Error ? err.name : typeof err)
  const canPastePlain = el !== null && clip !== null && clip.text !== ''
  // ダイアログがフォーカスを取る前（ここは同期的に実行される）にカーソル位置を覚えておく
  let selection: ReturnType<typeof saveSelection> = { type: 'none' }
  try {
    if (el) selection = saveSelection(el)
  } catch {
    /* カーソル位置が取れなければ末尾などブラウザ任せ */
  }
  let answer: 'plain' | 'cancel'
  try {
    answer = await askOnError(canPastePlain)
  } catch {
    // ダイアログすら出せないときはブラウザ標準の確認で聞く
    answer =
      canPastePlain &&
      window.confirm(
        'fuseji：貼り付ける内容に個人情報が含まれているか確認できませんでした。\nそのまま貼り付けますか？（キャンセルで貼り付けを中止）',
      )
        ? 'plain'
        : 'cancel'
  }
  if (answer !== 'plain' || !el || !clip) return
  try {
    await insertOrOffer(el, selection, { text: clip.text, html: clip.html || undefined, files: clip.files })
  } catch {
    /* ここまで失敗したら何も挿入しない（安全側） */
  }
}

window.addEventListener('paste', onPaste, true)
