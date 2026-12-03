# @fuseji/core

日本形式の個人情報・秘密情報を検出して伏せ字にする純粋関数。依存ゼロの TypeScript/ESM で、DOM・Chrome API・Node API に触りません。
Claude Code mod 版（リポジトリ直下の `hooks/`）と Chrome 拡張（`packages/chrome`）で共有しています。

```ts
import { detect, label, mask, previews, summarize, buildAllowlist } from '@fuseji/core'

const text = '田中様の電話は090-1234-5678です'
const findings = detect(text, { allow: buildAllowlist(['@acme.co.jp']), disabled: ['birthday'] })
summarize(findings) // '電話番号1件・人名（推定）1件'
mask(text, findings) // '[氏名_1]様の電話は[電話番号_1]です'
mask(text, findings, new Set(['[氏名_1]'])) // '田中様の電話は[電話番号_1]です'（指定したラベルは残す）
previews(text, findings) // 各検出箇所の前後の文脈（他の検出箇所もラベルに置き換え済み）
```

| 関数 | 内容 |
| --- | --- |
| `detect(text, { allow, disabled })` | 検出結果（元テキスト上の位置・種類・正規化した値）を出現順に返す |
| `label(findings)` | 各検出に `[電話番号_1]` のような連番ラベルを振る（同じ値は同じ番号） |
| `mask(text, findings, keep?)` | ラベルに置き換えた文。`keep` のラベルは元のまま残す（番号はずらさない） |
| `previews(text, findings, radius?)` | 検出箇所ごとの前後の文脈。元の値を含まない |
| `obscure(kind, value)` | 元の値を大半伏せた形（`09•-••••-••78`） |
| `summarize(findings)` | 「電話番号2件・メール1件」の形の要約 |
| `buildAllowlist(entries)` | 許可リスト（`@domain` でドメイン全体） |
| `normalize(text)` | 全角→半角などの正規化（1 文字 → 1 文字で長さを変えない） |
| `isValidMyNumber` / `luhn` | チェックサム |

テスト（Vitest）：

```bash
npm test --workspace @fuseji/core
```
