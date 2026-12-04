# 開発者向けドキュメント

fuseji は npm workspaces のモノレポです。Claude Code 版（mod）と Chrome 拡張版が、同じ検出ロジックを共有しています。

| ドキュメント | 内容 |
| --- | --- |
| このページ | 構成・準備・テスト・ローカルでの動かし方 |
| [検出するもの](detection.md) | 検出ルールの仕様（利用者向け。ルールを変えたらここを直す） |
| [Chrome 拡張の手動確認チェックリスト](chrome-manual-test.md) | 実サイト（claude.ai など）での確認項目 |
| [Chrome ウェブストアへの提出手順](chrome-store-release.md) | 限定公開での提出 |
| [配布ページ](https://nakamura226.github.io/fuseji/) | 利用者向け：Chrome 拡張のダウンロードとインストール手順（`site/` から GitHub Pages に出す） |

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
    test/store/            ストア用画像・インストール手順の図・配布ページの OG 画像の生成（npm run store:assets）
    store/                 ストアの掲載情報・プライバシーポリシー・画像
site/                      Chrome 拡張の配布ページ（index.html・style.css・og.png と、組み立てる build.mjs）
docs/                      ドキュメント（images/ は配布ページのインストール手順の図）
.github/workflows/pages.yml  配布ページを GitHub Pages に出すワークフロー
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
npm run zip --workspace @fuseji/chrome           # zip を 2 つ作る（ストア提出用の fuseji-chrome-<version>.zip と、配布用の fuseji-chrome.zip）
npm run store:assets --workspace @fuseji/chrome  # ストア用の画像、docs/images/ のインストール手順の図、site/ の OG 画像・動画・ファビコンを作り直す（動画は ffmpeg が要る）
npm run check:no-network --workspace @fuseji/chrome  # dist/ に通信が無いことを検査
```

## 配布ページ（GitHub Pages）

Chrome 拡張は、配布ページ <https://nakamura226.github.io/fuseji/> から配っています。ページの元は `site/` です（Jekyll は使わず、docs/ の Markdown も公開しません）。

| ファイル | 内容 |
| --- | --- |
| `site/index.html` | ページの本文。`{{version}}` は組み立てるときに `packages/chrome/package.json` の版に置き換わる |
| `site/style.css` | 見た目。フォントは端末にあるものだけ |
| `site/og.png` | OG 画像（1200×630）。`npm run store:assets --workspace @fuseji/chrome` で作り直す（`test/store/og-image.gen.ts`） |
| `site/demo.mp4`・`site/demo-poster.png` | ファーストビューの動画（元の文 → 確認ダイアログ → 伏せ字の結果）と最初の画面。拡張を読み込んだ Chromium で撮った静止画を ffmpeg でつなぐ（`test/store/demo-video.gen.ts`。`brew install ffmpeg` が要る） |
| `site/mark.svg` | ロゴマーク（伏せ字のラベル `[ ]` の中をペンで塗る）。ファビコンに使い、ナビには同じ図をインラインで置いている。変えるときは両方直す |
| `site/favicon-32.png`・`site/apple-touch-icon.png` | `mark.svg` を PNG にしたもの（`test/store/favicon.gen.ts`） |
| `site/build.mjs` | `_site/` に組み立てる。画像は `site/`・`packages/chrome/store/assets/`・`docs/images/` から写す |

ページは通信を足しません。スクリプト・外部のフォント・CDN・アクセス解析は使わず、CSP（`default-src 'none'`）で自分の画像と CSS だけを許しています。`site/build.mjs` は、外部を読み込む要素や、写していないファイルへの参照があると失敗します。

手元で見るには：

```bash
npm run site
```

```bash
python3 -m http.server 8765 --bind 127.0.0.1 -d _site
```

<http://127.0.0.1:8765/> を開きます。

### デプロイ

`.github/workflows/pages.yml` が `actions/deploy-pages` で出します。main に次の変更が入ると動きます。手で動かすときは `gh workflow run pages.yml`。

- `site/` の変更
- ページに載せる画像（`packages/chrome/store/assets/`・`docs/images/`・`packages/chrome/icons/`）の変更
- `packages/chrome/package.json` の変更（版の表示が変わる）

初回だけ、リポジトリの Settings → Pages の「Build and deployment」の Source を **GitHub Actions** にしておきます。

### ダウンロードボタンのしくみ

ボタンは `https://github.com/nakamura226/fuseji/releases/latest/download/fuseji-chrome.zip` に向いています。GitHub の「最新のリリース」（Latest）に添付した `fuseji-chrome.zip` が落ちてきます。

- **添付ファイルの名前は必ず `fuseji-chrome.zip`**（版の番号を付けない）。名前が違うとボタンが 404 になる
- zip は `manifest.json` を直下に置いた平らな形。Mac（ダブルクリック）でも Windows（すべて展開）でも、zip の名前から `fuseji-chrome` フォルダができるので、利用者はフォルダの名前を変えなくてよい
- Claude Code 版などのリリースを作るときは `--latest=false` を付け、Chrome 拡張のリリースを Latest のままにする（Latest が変わるとボタンが 404 になる）

## Chrome 拡張の新しい版を出す

リリースは GitHub Actions（`.github/workflows/release-chrome.yml`）が作ります。`packages/chrome/package.json` の `version` が変わった状態で main にマージされると、テスト → zip → タグ `chrome-v<版>` のリリース作成（zip を 2 つ添付し、Latest にする）まで自動で行います。タグがもうある版では何もしません。

1. `packages/chrome/package.json` の `version` を上げる（manifest の版はビルド時にここから入る）。`npm install --package-lock-only` で `package-lock.json` も合わせる
2. 手元でテストを通す

   ```bash
   npm test
   ```

3. 画面が変わったら画像を作り直す（`npm run store:assets --workspace @fuseji/chrome`）。配布ページの説明・手順も直す
4. PR を main にマージする。配布ページの作り直し（Pages）とリリースの作成（Release Chrome extension）が両方動く
5. Actions の「Release Chrome extension」が成功したことと、配布ページのボタンから落ちてくる zip が新しい版になっていることを確かめる（展開して `manifest.json` の `version` を見る）
6. Chrome ウェブストアに出すときは、リリースに添付された `fuseji-chrome-<版>.zip` を使う（[提出手順](chrome-store-release.md)）

テストが落ちるとリリースは作られません。直して main にマージし直すか、Actions の画面から「Re-run」してください（`gh workflow run release-chrome.yml` でも動きます）。

手元で zip を作るときは `npm run zip --workspace @fuseji/chrome` です。`packages/chrome/` に `fuseji-chrome.zip`（配布ページのボタン用）と `fuseji-chrome-<版>.zip`（ストア提出用）ができます。中身は同じです。

リリースノートは、配布ページへのリンクと、前のリリースからマージされた PR の一覧（GitHub が自動で作る）になります。足したいことがあればリリースを作った後に編集してください。

既存のリリースの zip を差し替えるときは `gh release upload chrome-v<版> packages/chrome/fuseji-chrome.zip --clobber` です。

利用者が更新するとき、前の zip がダウンロード フォルダに残っていると、新しい zip は `fuseji-chrome (1).zip` になり、展開したフォルダも `fuseji-chrome (1)` になります。配布ページの「新しい版に更新する」で、フォルダの名前は気にせず中身だけを入れ替えるよう案内しています。手順を変えるときはここも合わせて直してください。

## 検出ルールを変えるとき

手順は [CLAUDE.md](../CLAUDE.md) の「ルールを追加・変更するとき」に従います。利用者向けの仕様は [detection.md](detection.md) にだけ書きます（README には種類の一覧だけを置いています）。
