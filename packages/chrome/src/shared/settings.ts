// 設定の型・既定値・検証。content script と設定画面の両方から使う。
// 保存先は chrome.storage.sync（Google アカウントで同期されるのは Chrome 自身の機能で、
// 拡張はどこにも送信しない）。
import { KINDS, type Kind } from '@fuseji/core'

export type SiteId = 'claude' | 'chatgpt' | 'gemini'

export type Site = { id: SiteId; name: string; host: string }

/** manifest.json の content_scripts.matches と揃えること */
export const SITES: readonly Site[] = [
  { id: 'claude', name: 'Claude（claude.ai）', host: 'claude.ai' },
  { id: 'chatgpt', name: 'ChatGPT（chatgpt.com）', host: 'chatgpt.com' },
  { id: 'gemini', name: 'Gemini（gemini.google.com）', host: 'gemini.google.com' },
]

export function siteForHost(hostname: string): Site | undefined {
  return SITES.find(s => hostname === s.host)
}

export type Settings = {
  sites: Record<SiteId, boolean>
  kinds: Record<Kind, boolean>
  /** 検出から除外する値。`@example.co.jp` の形はドメイン全体 */
  allow: string[]
  /** この文字数未満の貼り付けは検査しない（0 なら常に検査） */
  minLength: number
}

export const STORAGE_KEY = 'settings'

export function defaultSettings(): Settings {
  return {
    sites: { claude: true, chatgpt: true, gemini: true },
    kinds: Object.fromEntries(KINDS.map(k => [k, true])) as Record<Kind, boolean>,
    allow: [],
    minLength: 0,
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/** 保存値を検証し、欠けている項目や型の合わない項目は既定値で埋める */
export function sanitize(raw: unknown): Settings {
  const s = defaultSettings()
  if (!isRecord(raw)) return s
  if (isRecord(raw.sites)) {
    for (const site of SITES) {
      const v = raw.sites[site.id]
      if (typeof v === 'boolean') s.sites[site.id] = v
    }
  }
  if (isRecord(raw.kinds)) {
    for (const k of KINDS) {
      const v = raw.kinds[k]
      if (typeof v === 'boolean') s.kinds[k] = v
    }
  }
  if (Array.isArray(raw.allow)) {
    s.allow = raw.allow
      .filter((x): x is string => typeof x === 'string')
      .map(x => x.trim())
      .filter(x => x !== '')
  }
  if (typeof raw.minLength === 'number' && Number.isFinite(raw.minLength)) {
    s.minLength = Math.max(0, Math.floor(raw.minLength))
  }
  return s
}

export function disabledKinds(s: Settings): Kind[] {
  return KINDS.filter(k => !s.kinds[k])
}

export async function loadSettings(): Promise<Settings> {
  const got = await chrome.storage.sync.get(STORAGE_KEY)
  return sanitize(got[STORAGE_KEY])
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.sync.set({ [STORAGE_KEY]: sanitize(s) })
}

/** 設定が変わったら呼ぶ。戻り値で購読をやめる */
export function watchSettings(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'sync' && STORAGE_KEY in changes) cb(sanitize(changes[STORAGE_KEY]!.newValue))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
