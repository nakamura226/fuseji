// ビルド成果物（dist/）が通信しないことを機械的に確かめる。
// - manifest の権限が storage だけで、host_permissions などが無いこと
// - content_scripts の matches が 3 サイトだけであること
// - バンドルに通信や外部読み込みの API が含まれていないこと
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const errors = []

const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))
const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...b].sort())

if (!same(manifest.permissions, ['storage'])) errors.push(`permissions が storage だけではない: ${JSON.stringify(manifest.permissions)}`)
for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'background', 'externally_connectable', 'web_accessible_resources', 'declarative_net_request']) {
  if (key in manifest) errors.push(`manifest に ${key} がある`)
}
const SITES = ['https://claude.ai/*', 'https://chatgpt.com/*', 'https://gemini.google.com/*']
for (const cs of manifest.content_scripts ?? []) {
  if (!same(cs.matches, SITES)) errors.push(`content_scripts.matches が 3 サイトではない: ${JSON.stringify(cs.matches)}`)
}
if (!/connect-src 'none'/.test(manifest.content_security_policy?.extension_pages ?? '')) {
  errors.push("extension_pages の CSP に connect-src 'none' が無い")
}

const FORBIDDEN = [
  [/\bfetch\s*\(/, 'fetch('],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/\bsendBeacon\b/, 'navigator.sendBeacon'],
  [/\bimportScripts\b/, 'importScripts'],
  [/\bimport\s*\(/, 'dynamic import()'],
  [/\bRTCPeerConnection\b/, 'RTCPeerConnection'],
  [/\bchrome\.runtime\.(?:sendMessage|connect)\b/, 'chrome.runtime messaging'],
  [/createElement\(\s*["'](?:script|img|iframe|link)["']/, 'createElement(script|img|iframe|link)'],
  [/https?:\/\//, 'URL literal'],
]
for (const file of readdirSync(dist).filter(f => f.endsWith('.js') || f.endsWith('.html'))) {
  const src = readFileSync(join(dist, file), 'utf8')
  for (const [re, name] of FORBIDDEN) {
    if (re.test(src)) errors.push(`${file} に ${name} が含まれている`)
  }
  if (file.endsWith('.html') && /<script[^>]+src=["'](?!options\.js)/.test(src)) errors.push(`${file} が外部スクリプトを読み込んでいる`)
}

if (errors.length > 0) {
  console.error('通信チェックに失敗しました:\n' + errors.map(e => `  - ${e}`).join('\n'))
  process.exit(1)
}
console.log('通信チェック OK: 権限は storage のみ、通信 API・外部読み込みなし')
