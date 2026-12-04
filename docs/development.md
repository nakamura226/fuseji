# 開発者向けドキュメント

fuseji は npm workspaces のモノレポです。Claude Code 版（mod）と Chrome 拡張版が、同じ検出ロジックを共有しています。

| ドキュメント | 内容 |
| --- | --- |
| このページ | 構成・準備・テスト・ローカルでの動かし方 |
| [検出するもの](detection.md) | 検出ルールの仕様（利用者向け。ルールを変えたらここを直す） |
| [Chrome 拡張の手動確認チェックリスト](chrome-manual-test.md) | 実サイト（claude.ai など）での確認項目 |
| [Chrome ウェブストアへの提出手順](chrome-store-release.md) | 限定公開での提出 |
| [Chrome 拡張を GitHub からインストールする](install-chrome.md) | 利用者向けのインストール手順（リリースの zip を使う） |

## 構成

```
hooks/                     Claude Code 版（mod）。リポジトリ直下がそのままプラグイン
  register.ts              prompt.submit フック（ダイアログ・マスク・fail-closed）
  choices.ts               「種類を選んでマスク」の選択肢を 4 つまでにまとめる
  detect.ts                packages/core の再エクスポート
  register.test.ts         mod のテスト（claude plugin test）
.claude-plugin/            プラグインのマニフェストとマーケットプレイス定義
packages/
  core/                    検出ロジック。依存ゼロの純粋な TypeScript（DOM・Chrome API・Node API に触らない）
    src/detect.ts          ルール・正規化・チェックサム・ラベル・マスク・プレビュー
    test/detect.spec.ts    Vitest
  chrome/                  Chrome 拡張（Manifest V3。core を esbuild でバンドル）
    manifest.json          権限は storage のみ（version はビルド時に package.json から入れる）
    src/content/           content script（index.ts の流れ、dialog.ts、adapters.ts＝サイトごとの挿入方法、editable.ts）
    src/shared/settings.ts 設定（chrome.storage.sync）
    src/options/           設定画面
    scripts/               build.mjs（→ dist/）、check-no-network.mjs（成果物に通信が無いことの検査）
    test/                  Playwright（拡張を読み込んだ Chromium で実行）
    test/store/            ストア用画像とインストール手順の図の生成（npm run store:assets）
    store/                 ストアの掲載情報・プライバシーポリシー・画像
docs/                      ドキュメント
```

## 準備

Node.js 22 以降が必要です（Vitest が 20.19 未満では動きません）。リポジトリ直下で：

```bash
npm ci
```

## テスト

| 対象 | コマンド | 中身 |
| --- | --- | --- |
| core と Chrome 拡張 | `npm test` | core の Vitest、拡張のビルド → 通信チェック → Playwright |
| 型チェック | `npm run typecheck` | core・拡張の tsc |
| Claude Code 版 | `claude plugin validate .` | マニフェストとフックの検査 |
| Claude Code 版 | `claude plugin test .` | `hooks/*.test.ts` |

`claude plugin test .` はフォルダ以下の `*.test.ts` をすべて拾うので、core と拡張のテストは `*.spec.ts` にしています。

拡張の Playwright テストは、claude.ai・chatgpt.com・gemini.google.com へのリクエストをすべてテストページで応答します（実サイトには接続しません）。テストページには textarea・素の contenteditable・ProseMirror・Quill の入力欄があり、本物のクリップボードと Ctrl+V で確かめます。

## core の API

```ts
import { detect, label, mask, previews, summarize, buildAllowlist } from '@fuseji/core'

const text = '田中様の電話は090-1234-5678です'
const findings = detect(text, { allow: buildAllowlist(['@acme.co.jp']), disabled: ['birthday'] })
summarize(findings) // '電話番号1件・人名（推定）1件'
mask(text, findings) // '[氏名_1]様の電話は[電話番号_1]です'
mask(text, findings, new Set(['[氏名_1]'])) // '田中様の電話は[電話番号_1]です'（指定したラベルは残す）
```

| 関数 | 内容 |
| --- | --- |
| `detect(text, { allow, disabled })` | 検出結果（元テキスト上の位置・種類・正規化した値）を出現順に返す |
| `label(findings)` | 各検出に `[電話番号_1]` のような連番ラベルを振る（同じ値は同じ番号） |
| `mask(text, findings, keep?)` | ラベルに置き換えた文。`keep` のラベルは元のまま残す（番号はずらさない）。JSON の引用符の無い値は引用符付きにする |
| `previews(text, findings, radius?)` | 検出箇所ごとの前後の文脈。元の値を含まない |
| `obscure(kind, value)` | 元の値を大半伏せた形（`09•-••••-••78`） |
| `summarize(findings)` | 「電話番号2件・メール1件」の形の要約 |
| `buildAllowlist(entries)` | 許可リスト（`@domain` でドメイン全体） |
| `normalize(text)` | 全角→半角などの正規化（1 文字 → 1 文字で長さを変えない） |
| `isValidMyNumber` / `luhn` | チェックサム |

## ローカルで動かす

### Claude Code 版

インストール済みの fuseji があると、二重に読み込まれてダイアログが 2 回出ることがあります。確かめる間は止めておきます。

```bash
claude plugin disable fuseji
```

リポジトリ直下で、そのセッションだけ手元の版を読み込みます。

```bash
claude --plugin-dir .
```

終わったら戻します。

```bash
claude plugin enable fuseji
```

手元のフォルダを常用するときは、`claude plugin marketplace add "$(pwd)"` のあと `claude plugin install fuseji@fuseji`。編集したら Claude Code の中で `/reload-plugins` を打つと反映されます。

### Chrome 拡張

```bash
npm run build --workspace @fuseji/chrome
```

`chrome://extensions` で「パッケージ化されていない拡張機能を読み込む」から `packages/chrome/dist` を選びます。ソースを変えたら、ビルドして fuseji の再読み込みボタン（↻）を押し、対象サイトのタブも再読み込みします。

その他のコマンド：

```bash
npm run zip --workspace @fuseji/chrome           # ストア提出用の zip（fuseji-chrome-<version>.zip）
npm run store:assets --workspace @fuseji/chrome  # ストア用の画像と docs/images/ のインストール手順の図を作り直す
npm run check:no-network --workspace @fuseji/chrome  # dist/ に通信が無いことを検査
```

## GitHub のリリースで Chrome 拡張を配る

利用者は [インストール手順](install-chrome.md) のとおり、リリースに添付した zip から入れます。新しい版を出すときは：

1. `packages/chrome/package.json` の `version` を上げる（manifest の版はビルド時にここから入る）
2. テストを通し、zip を作る

   ```bash
   npm test
   ```

   ```bash
   npm run zip --workspace @fuseji/chrome
   ```

3. main にマージした状態で、タグ `chrome-v<版>` のリリースを作り、zip を添付する

   ```bash
   gh release create chrome-v0.1.0 packages/chrome/fuseji-chrome-0.1.0.zip --title "fuseji Chrome 拡張 0.1.0" --notes-file <リリースノート>
   ```

リリースノートには、変更点と [インストール手順](https://github.com/nakamura226/fuseji/blob/main/docs/install-chrome.md) へのリンクを書きます。zip の中身は `manifest.json` が直下にある形（フォルダで包まない）なので、展開したフォルダをそのまま読み込めます。

## 検出ルールを変えるとき

手順は [CLAUDE.md](../CLAUDE.md) の「ルールを追加・変更するとき」に従います。利用者向けの仕様は [detection.md](detection.md) にだけ書きます（README には種類の一覧だけを置いています）。
