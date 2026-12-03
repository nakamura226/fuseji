// 入力欄の特定・カーソル位置の保存と復元・テキストの挿入。サイトに依存しない部品だけを置く。

export type TextControl = HTMLTextAreaElement | HTMLInputElement
export type Editable = TextControl | HTMLElement

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', ''])

export function isTextControl(el: Element): el is TextControl {
  if (el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type)
}

/** contenteditable の一番外側（エディタのルート）を返す */
function editableRoot(el: HTMLElement): HTMLElement {
  let root = el
  while (root.parentElement?.isContentEditable) root = root.parentElement
  return root
}

/** 貼り付けイベントの宛先になっている入力欄。入力欄でなければ null */
export function editableFromEvent(e: Event): Editable | null {
  for (const node of e.composedPath()) {
    if (!(node instanceof HTMLElement)) continue
    if (isTextControl(node)) return node.readOnly || node.disabled ? null : node
    if (node.isContentEditable) return editableRoot(node)
  }
  return null
}

export type SavedSelection =
  | { type: 'control'; start: number; end: number }
  | { type: 'range'; range: Range }
  | { type: 'none' }

export function saveSelection(el: Editable): SavedSelection {
  if (isTextControl(el)) {
    return { type: 'control', start: el.selectionStart ?? el.value.length, end: el.selectionEnd ?? el.value.length }
  }
  const sel = el.ownerDocument.getSelection()
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0)
    if (el.contains(range.commonAncestorContainer)) return { type: 'range', range: range.cloneRange() }
  }
  return { type: 'none' }
}

/** 入力欄にフォーカスを戻し、貼り付けた時点のカーソル位置（選択範囲）に戻す */
export function restoreSelection(el: Editable, saved: SavedSelection): void {
  el.focus({ preventScroll: true })
  if (saved.type === 'control' && isTextControl(el)) {
    el.setSelectionRange(saved.start, saved.end)
  } else if (saved.type === 'range' && saved.range.startContainer.isConnected) {
    const sel = el.ownerDocument.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(saved.range)
  }
}

/** 入力欄の現在の中身（挿入できたかの確認に使う） */
export function contentOf(el: Editable): string {
  return isTextControl(el) ? el.value : (el.textContent ?? '')
}

export const nextFrame = (): Promise<void> =>
  new Promise(resolve => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
  })

export type Payload = {
  text: string
  /** 「そのまま貼り付け」のときだけ元の HTML を渡す（伏せ字にするときは渡さない） */
  html?: string
  files?: File[]
}

/**
 * document.execCommand('insertText')。textarea・素の contenteditable で使う。
 * ブラウザの通常の入力として扱われるので undo 履歴に残り、input イベントも出る。
 */
export function insertTextCommand(el: Editable, text: string): boolean {
  el.focus({ preventScroll: true })
  // 非推奨 API だが、入力欄のフレームワーク（React など）に正しく伝わる挿入方法として今も最も確実
  return el.ownerDocument.execCommand('insertText', false, text)
}

/** setRangeText で直接書き換え、input イベントを出す（execCommand が使えないときの予備） */
export function insertBySetRangeText(el: TextControl, text: string): void {
  const start = el.selectionStart ?? el.value.length
  const end = el.selectionEnd ?? el.value.length
  el.setRangeText(text, start, end, 'end')
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }))
}

/**
 * 合成した paste イベントを入力欄に送り直す。ProseMirror・Quill などのリッチエディタは
 * paste イベントの clipboardData を自分で読んで挿入するので、この方法が一番自然に入る。
 * 戻り値はエディタがイベントを処理した（preventDefault した）か。
 *
 * 送り直したイベントを自分の検査がもう一度拾わないよう、呼び出し側で `markRefire` を使う。
 */
export function refirePaste(el: Editable, payload: Payload, markRefire: (ev: Event) => void): boolean {
  const dt = new DataTransfer()
  dt.setData('text/plain', payload.text)
  if (payload.html) dt.setData('text/html', payload.html)
  for (const f of payload.files ?? []) dt.items.add(f)
  const ev = new ClipboardEvent('paste', {
    clipboardData: dt,
    bubbles: true,
    cancelable: true,
    composed: true,
  })
  markRefire(ev)
  // カーソルのある要素に送る（エディタはイベントの宛先が自分の中かを確認する）
  const sel = el.ownerDocument.getSelection()
  const anchor = sel?.anchorNode
  const target =
    anchor && el.contains(anchor) ? (anchor instanceof Element ? anchor : anchor.parentElement ?? el) : el
  target.dispatchEvent(ev)
  return ev.defaultPrevented
}
