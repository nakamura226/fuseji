# fuseji

送信前に個人情報を伏せ字にする Claude Code mod と、同じ検出を貼り付け時にかける Chrome 拡張（fuseji-chrome）のモノレポ（npm workspaces）。

- mod（リポジトリ直下）：`prompt.submit` をフックし、日本形式の個人情報・秘密情報を検出したら確認ダイアログ（マスクして送信／そのまま送信／キャンセル）を出す。
- Chrome 拡張（`packages/chrome`）：claude.ai・chatgpt.com・gemini.google.com の paste を capture で止め、Shadow DOM のダイアログ（伏せ字にして貼り付け／そのまま貼り付け／キャンセル）を出して元のカーソル位置に挿入する。
- 検出ロジック（`packages/core`）は両方で共有する。二重実装しない。

mod の API（`$`、イベント、テストキット）は Claude Code 組み込みの plugin-authoring スキルで調べる。API はバージョンごとに変わるので、記憶ではなくスキルが示す型定義（`claude-code.d.ts`）を見ること。

## 構成

```
hooks/
  register.ts        mod 本体（prompt.submit フック）。薄く保つ
  register.test.ts   mod のテスト（ダイアログの各選択肢・キャンセル・fail-closed）
  choices.ts         「種類を選んでマスク」の 2 問目の選択肢（4 つまでにまとめる）。純粋関数
  detect.ts          packages/core/src/detect.ts の再エクスポートだけ
.claude-plugin/
  plugin.json        マニフェスト（userConfig の allowlist を含む）
  marketplace.json   GitHub からインストールするためのマーケットプレイス定義
packages/
  core/
    src/detect.ts    検出ロジック（ルール・正規化・チェックサム・マスク・プレビュー）。純粋関数のみ
    test/detect.spec.ts  Vitest の単体テスト
  chrome/
    manifest.json    MV3。permissions は storage のみ、host_permissions なし
    src/content/     content script（index.ts の流れ、dialog.ts、adapters.ts＝サイトごとの挿入方法、editable.ts）
    src/shared/settings.ts  設定（chrome.storage.sync）
    src/options/     設定画面
    scripts/         build.mjs（esbuild → dist/）、check-no-network.mjs（成果物に通信が無いことの検査）
    test/            Playwright（拡張を読み込んだ Chromium。3 サイトへのリクエストはテストページで応答）
    store/           ストア提出用の掲載情報・プライバシーポリシー・画像（assets/）
docs/
  detection.md         検出ルールの仕様（利用者向け。mod と拡張で共通）
  development.md       開発者向け（構成・テスト・ローカルでの動かし方・core の API）
  chrome-manual-test.md  実サイトでの手動確認チェックリスト
  chrome-store-release.md  Chrome ウェブストアへの提出手順（限定公開）
  install-chrome.md    配布ページへの案内だけ（手順の本文は site/index.html にある）
  images/              配布ページのインストール手順の図（npm run store:assets で作り直す）
site/
  index.html, style.css  Chrome 拡張の配布ページ（GitHub Pages：https://nakamura226.github.io/fuseji/）。スクリプト・外部の読み込みなし
  build.mjs            _site/ に組み立てる（版の番号を入れ、画像を site・store/assets・docs/images から写し、外部の読み込みが無いか検査）
  og.png, demo.mp4, demo-poster.png, favicon-32.png, apple-touch-icon.png  生成物（npm run store:assets で作り直す。動画は ffmpeg が要る）
  mark.svg             ロゴマーク（ファビコン）。ナビの index.html にも同じ図をインラインで置いている
.github/workflows/pages.yml  配布ページのデプロイ（actions/deploy-pages）
.github/workflows/release-chrome.yml  packages/chrome の version を上げて main にマージすると、テスト → zip → chrome-v<版> のリリースを作る
```

**ドキュメントの書き分け**：README（ルート＝Claude Code 版、`packages/chrome/README.md`＝Chrome 拡張版）は使う人向けにする。開発・テスト・リリースの手順や実装の説明は `docs/` に書き、README には載せない。検出ルールの詳細は `docs/detection.md` にだけ書き、README には種類の一覧とリンクだけを置く。

検出ルールの追加・修正は `packages/core/src/detect.ts` で行う。`hooks/register.ts` や `packages/chrome` に判定ロジックを書かない。
将来 mod を `packages/mod` に移す前提。`hooks/detect.ts` は相対パスで core を読むので、移すときはパスを直す。

## 守ること

- **通信は一切しない。** 検出は正規表現・チェックサム・小さな辞書だけで行う。外部 API、`$.model`、ネットワークを使った判定を足さない。Chrome 拡張では `fetch`・`XMLHttpRequest`・外部スクリプト・`host_permissions`・background を足さない（`check-no-network.mjs` が落とす）。権限は `storage` だけ。配布ページ（`site/`）にも外部のフォント・CDN・アクセス解析・スクリプトを足さない（`site/build.mjs` と CSP が落とす）。
- **core は純粋に保つ。** `packages/core` から DOM・Chrome API・Node API・依存パッケージを使わない。
- **元の値を表示しない。** ダイアログの質問文・`$.ui.log`・toast などに検出した値そのものを出さない。出すのは種類と件数だけ。Chrome 拡張のダイアログは `previews()`（伏せ字にした文脈）と `obscure()`（大半を伏せた形）だけを出す。`console` にも値を出さない。
- **クリップボード由来の文字列は `textContent` で入れる。** ダイアログで `innerHTML` を使わない。ダイアログは closed Shadow DOM（テストは CDP の `pierce` で中を見る）。
- **fail-closed を崩さない。** `prompt.submit` フックの `.catch(($, e, next) => next.called ? next(e) : { drop })` を消さない。`$.ui.ask` が reject したとき（閉じた・`-p`）も drop する。迷ったら送信を止める側に倒す。Chrome 拡張でも、検査や挿入で想定外のエラーが起きたら素通りさせず警告ダイアログ（既定はキャンセル）を出す。
- **正規化は 1 文字 → 1 文字。** `normalize()` は長さを変えない置換だけにする（位置を元テキストにそのまま使っているため）。NFKC など長さが変わる変換を入れるとマスク位置がずれる。
- **テスト用のダミーキーは実行時に組み立てる。** `'gh' + 'p_' + ...` のように分割して書き、キー形式の文字列をファイルにそのまま残さない。GitHub の push protection やシークレットスキャナに検出される。
- **テストの個人情報は架空の値だけ。** 実在の人物・電話番号・メールアドレスを使わない。メールは `acme.co.jp` など、番号は `090-1234-5678` などの明らかなダミーにする。

## ルールを追加・変更するとき

次をまとめて行う。

1. `packages/core/src/detect.ts` にルールを書く（`Kind`・`KINDS`・`LEVEL`・`DISPLAY`・`MASK_LABEL`・`RULES` のすべてに追加）
2. `packages/core/test/detect.spec.ts` に陽性と陰性の両方のテストを書く。誤検知の修正なら、まずその誤検知を再現するテストを書いてから直す
3. `docs/detection.md` の条件の表を更新する。種類を足したときは、README 2 つの「検出するもの」の一覧とストア説明文 `packages/chrome/store/listing.md` も直す
4. 取りこぼしや誤検知の傾向が変わるなら `docs/detection.md` の「検出の限界」も更新する
5. Chrome 拡張の設定画面と mod の `disable` は `KINDS` から自動で決まる。ルートの README の「検出しない種類」の表は手で直す

`KINDS` の並びは優先度（重なった検出は先のルールが勝つ）と質問文の並び順を兼ねている。

## ハマりどころ

- `userConfig` の `type` は `string` / `number` / `boolean` / `directory` / `file` のみ。配列は `"type": "string", "multiple": true` で表す。
- テストキットの `$.prompt.submit` は `origin` と `wait` を含む完全な入力を要求する。`register.test.ts` の `typed()` を使う。フック側では `e.origin` が無い場合にも備える（`e.origin?.kind`）。
- テストで同じイベントに `on(...)` を 2 回登録するとモジュールが読み込まれない。エンジン役のフックは `register.test.ts` の `engine()` にまとめてある。
- `test(name, options, body)` の options は第 2 引数（第 3 引数ではない）。
- `$.ui.ask` の選択肢は 2〜4 個。`multiSelect: true` の答えはラベルのカンマ区切りで返るので、選択肢のラベルに ASCII のカンマを入れない。選択肢に無い答え（Other）は止める。
- Chrome 拡張のテストは `context.route` で 3 サイトをテストページに差し替える。`chrome-extension://` は route しない（設定画面の JS/CSS まで 404 になる）。
- 拡張の ID はパッケージ化されていない拡張のフォルダの絶対パスから決まる（`test/helpers.ts` の `extensionId()`）。
- `document.execCommand('insertText')` は `beforeinput` を出さない。ProseMirror・Quill には合成 paste を送り直すのが確実で、textarea は合成 paste では入らない（既定動作が無い）ので execCommand を使う。
- スラッシュコマンド（`e.command`）と自動で届くプロンプト（タスク通知・スケジュール実行・他セッション・他の mod）は検査しない。誰も答えられず止まり続けるため。
