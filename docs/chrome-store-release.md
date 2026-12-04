# Chrome ウェブストアへの提出手順

Chrome 拡張を Chrome ウェブストアに**限定公開**で出す手順です。提出はデベロッパー アカウントの持ち主が、ダッシュボードで手作業で行います。

提出に使うものは `packages/chrome/store/` にあります。

| ファイル | 内容 |
| --- | --- |
| `listing.md` | 掲載情報（概要・詳細な説明・カテゴリ・審査用の回答） |
| `privacy-policy.md` | プライバシーポリシー（公開 URL は下記） |
| `assets/` | スクリーンショットとプロモーション タイル（`npm run store:assets --workspace @fuseji/chrome` で作り直せます） |

提出の前に [手動確認チェックリスト](chrome-manual-test.md) を一通り済ませておきます。

## 1. 事前準備（初回だけ）

- [ ] [Chrome Web Store デベロッパー ダッシュボード](https://chrome.google.com/webstore/devconsole) でデベロッパー登録（登録料 5 米ドル、1 回のみ）
- [ ] アカウントの連絡先メールを確認済みにする（未確認だと公開できません）
- [ ] プライバシーポリシーの公開 URL が開けることを確認する（main にマージ後）：
  `https://github.com/nakamura226/fuseji/blob/main/packages/chrome/store/privacy-policy.md`

## 2. パッケージを作る

リポジトリ直下で：

```bash
npm ci
```

```bash
npm test --workspace @fuseji/chrome
```

```bash
npm run zip --workspace @fuseji/chrome
```

`packages/chrome/fuseji-chrome-<version>.zip` ができます（ビルド → 通信チェック → zip）。ストアに出すのはこちらです（同時にできる `fuseji-chrome.zip` は、GitHub のリリースに添付する配布用で、中身は同じです）。バージョンは `packages/chrome/package.json` の `version` です。2 回目以降の提出では必ず上げてください（同じ版は受け付けられません）。

## 3. ダッシュボードで入力する

「新しいアイテム」から zip をアップロードし、各タブを `listing.md` のとおりに埋めます。

**ストアの掲載情報**
- [ ] 説明：`listing.md` の「詳細な説明」
- [ ] カテゴリ：仕事効率化 / 言語：日本語
- [ ] ストアアイコン：`packages/chrome/icons/128.png`
- [ ] スクリーンショット：`packages/chrome/store/assets/screenshot-1〜4`
- [ ] プロモーション タイル（小）：`packages/chrome/store/assets/promo-small.png`
- [ ] 公式 URL：なし／ホームページ URL：`https://github.com/nakamura226/fuseji`
- [ ] サポート URL：`https://github.com/nakamura226/fuseji/issues`

**プライバシーへの取り組み**
- [ ] 単一用途の説明：`listing.md` の「単一用途の説明」
- [ ] 権限の理由（`storage`・ホスト権限）：`listing.md` の「権限の理由」
- [ ] リモートコード：使用しない
- [ ] データの使用：`listing.md` の「データの使用」のとおりに申告し、3 つの遵守事項にチェック
- [ ] プライバシーポリシー URL：上記の公開 URL

**配布**
- [ ] 公開範囲：**限定公開（Unlisted）**
  - ストアの検索や一覧には出ず、アイテムのページのリンクを知っている人だけがインストールできます
  - 審査は「公開」と同じく行われるので、掲載情報・画像・プライバシーポリシーはすべて必要です
  - あとで「公開」に切り替えるときは、ダッシュボードの「配布」で公開範囲を変えて保存するだけです（再審査が入ることがあります）
- [ ] 地域：すべて（日本だけにしてもよい）

## 4. 審査に出す

「審査用に送信」を押します。審査は通常数日かかります。content script を特定サイトに注入する拡張は、審査が長めになることがあります。
却下されたときは、メールで届く理由（違反ポリシー名）を確認し、`listing.md` の該当する回答を直して再提出します。

## 公開後

- 限定公開なので、ストアのアイテムのページの URL（`https://chromewebstore.google.com/detail/…`）を使ってもらう人に直接伝える
- `packages/chrome/README.md` の「インストール」にストアのリンクを足す（コメントで場所を示してあります。リンクを載せると、README を見た人は誰でもインストールできます）
- 不具合報告は GitHub Issues で受ける
