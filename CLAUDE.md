# fuseji

送信前に個人情報を伏せ字にする Claude Code mod。`prompt.submit` をフックし、日本形式の個人情報・秘密情報を検出したら確認ダイアログ（マスクして送信／そのまま送信／キャンセル）を出す。

mod の API（`$`、イベント、テストキット）は Claude Code 組み込みの plugin-authoring スキルで調べる。API はバージョンごとに変わるので、記憶ではなくスキルが示す型定義（`claude-code.d.ts`）を見ること。

## 構成

```
hooks/
  detect.ts          検出ロジック（ルール・正規化・チェックサム・マスク）。純粋関数のみ
  detect.test.ts     検出ロジックの単体テスト
  register.ts        mod 本体（prompt.submit フック）。薄く保つ
  register.test.ts   mod のテスト（ダイアログの各選択肢・キャンセル・fail-closed）
.claude-plugin/
  plugin.json        マニフェスト（userConfig の allowlist を含む）
  marketplace.json   GitHub からインストールするためのマーケットプレイス定義
```

検出ルールの追加・修正は `detect.ts` で行う。`register.ts` に判定ロジックを書かない。

## 確認コマンド

```bash
claude plugin validate .
claude plugin test .
```

変更したら必ず両方を流し、テストが全件通ることを確認する。実エンジンでの確認は `claude -p --plugin-dir . "連絡先は 090-1234-5678 です" < /dev/null`（誰も答えられないので「送信を止めました」で止まれば正しい）。

## 守ること

- **通信は一切しない。** 検出は正規表現・チェックサム・小さな辞書だけで行う。外部 API、`$.model`、ネットワークを使った判定を足さない。
- **元の値を表示しない。** ダイアログの質問文・`$.ui.log`・toast などに検出した値そのものを出さない。出すのは種類と件数だけ。
- **fail-closed を崩さない。** `prompt.submit` フックの `.catch(($, e, next) => next.called ? next(e) : { drop })` を消さない。`$.ui.ask` が reject したとき（閉じた・`-p`）も drop する。迷ったら送信を止める側に倒す。
- **正規化は 1 文字 → 1 文字。** `normalize()` は長さを変えない置換だけにする（位置を元テキストにそのまま使っているため）。NFKC など長さが変わる変換を入れるとマスク位置がずれる。
- **テスト用のダミーキーは実行時に組み立てる。** `'gh' + 'p_' + ...` のように分割して書き、キー形式の文字列をファイルにそのまま残さない。GitHub の push protection やシークレットスキャナに検出される。
- **テストの個人情報は架空の値だけ。** 実在の人物・電話番号・メールアドレスを使わない。メールは `acme.co.jp` など、番号は `090-1234-5678` などの明らかなダミーにする。

## ルールを追加・変更するとき

次をまとめて行う。

1. `detect.ts` にルールを書く（`Kind`・`KINDS`・`LEVEL`・`DISPLAY`・`MASK_LABEL`・`RULES` のすべてに追加）
2. `detect.test.ts` に陽性と陰性の両方のテストを書く。誤検知の修正なら、まずその誤検知を再現するテストを書いてから直す
3. `README.md` の「検出するもの」の表を更新する
4. 取りこぼしや誤検知の傾向が変わるなら「既知の限界」も更新する

`KINDS` の並びは優先度（重なった検出は先のルールが勝つ）と質問文の並び順を兼ねている。

## ハマりどころ

- `userConfig` の `type` は `string` / `number` / `boolean` / `directory` / `file` のみ。配列は `"type": "string", "multiple": true` で表す。
- テストキットの `$.prompt.submit` は `origin` と `wait` を含む完全な入力を要求する。`register.test.ts` の `typed()` を使う。フック側では `e.origin` が無い場合にも備える（`e.origin?.kind`）。
- テストで同じイベントに `on(...)` を 2 回登録するとモジュールが読み込まれない。エンジン役のフックは `register.test.ts` の `engine()` にまとめてある。
- `test(name, options, body)` の options は第 2 引数（第 3 引数ではない）。
- スラッシュコマンド（`e.command`）と自動で届くプロンプト（タスク通知・スケジュール実行・他セッション・他の mod）は検査しない。誰も答えられず止まり続けるため。
