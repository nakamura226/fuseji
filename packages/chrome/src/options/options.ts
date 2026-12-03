// 設定画面。変更のたびに chrome.storage.sync へ保存する。通信はしない。
import { DISPLAY, KINDS, LEVEL, type Level } from '@fuseji/core'

import { SITES, type Settings, defaultSettings, loadSettings, saveSettings } from '../shared/settings'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const LEVELS: { level: Level; title: string }[] = [
  { level: 'strong', title: '強い警告' },
  { level: 'normal', title: '通常の警告' },
  { level: 'weak', title: '控えめな警告（推定）' },
]

let current: Settings = defaultSettings()

function checkbox(name: string, text: string, checked: boolean, onChange: (v: boolean) => void): HTMLLabelElement {
  const label = document.createElement('label')
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.name = name
  input.checked = checked
  input.addEventListener('change', () => onChange(input.checked))
  label.append(input, document.createTextNode(text))
  return label
}

function render(): void {
  $('sites').replaceChildren(
    ...SITES.map(s =>
      checkbox(`site-${s.id}`, s.name, current.sites[s.id], v => {
        current.sites[s.id] = v
        void save()
      }),
    ),
  )

  $('kinds').replaceChildren(
    ...LEVELS.map(({ level, title }) => {
      const group = document.createElement('div')
      group.className = 'group'
      const h = document.createElement('h3')
      const dot = document.createElement('span')
      dot.className = `dot ${level}`
      h.append(dot, document.createTextNode(title))
      const list = document.createElement('div')
      list.className = 'checks'
      for (const k of KINDS.filter(k => LEVEL[k] === level)) {
        list.append(
          checkbox(`kind-${k}`, DISPLAY[k], current.kinds[k], v => {
            current.kinds[k] = v
            void save()
          }),
        )
      }
      group.append(h, list)
      return group
    }),
  )

  allowBox.value = current.allow.join('\n')
  minLengthBox.value = String(current.minLength)
}

let statusTimer: ReturnType<typeof setTimeout> | undefined
function show(text: string): void {
  const status = $('status')
  status.textContent = text
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => (status.textContent = ''), 2000)
}

async function save(): Promise<void> {
  try {
    await saveSettings(current)
    show('保存しました')
  } catch {
    show('保存できませんでした（許可リストが長すぎる可能性があります）')
  }
}

// 許可リスト：打っている間は少し待ってから保存し、欄を離れたときやタブを閉じるときはすぐ保存する
const allowBox = $<HTMLTextAreaElement>('allow')
let allowTimer: ReturnType<typeof setTimeout> | undefined
function commitAllow(): void {
  clearTimeout(allowTimer)
  const next = allowBox.value
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s !== '')
  if (next.join('\n') === current.allow.join('\n')) return
  current.allow = next
  void save()
}
allowBox.addEventListener('input', () => {
  clearTimeout(allowTimer)
  allowTimer = setTimeout(commitAllow, 300)
})
allowBox.addEventListener('blur', commitAllow)
window.addEventListener('pagehide', commitAllow)

const minLengthBox = $<HTMLInputElement>('minLength')
minLengthBox.addEventListener('change', () => {
  const n = Number(minLengthBox.value)
  current.minLength = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  minLengthBox.value = String(current.minLength)
  void save()
})

$('reset').addEventListener('click', () => {
  current = defaultSettings()
  render()
  void save()
})

render()
loadSettings().then(
  s => {
    current = s
    render()
  },
  () => show('設定を読み込めませんでした（既定値を表示しています）'),
)
