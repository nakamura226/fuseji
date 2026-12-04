// ストア用の画像と配布ページの動画で共通に使う、架空のチャット画面とダミーの文。
// 実在のサービスの見た目は使わない。値はすべてダミー。

export const FONT = `"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif`

/** 架空のチャット画面。入力欄は textarea（#ta） */
export const CHAT = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box } body { margin: 0; height: 100vh; display: flex; font: 15px/1.7 ${FONT}; color: #1f2328; background: #fafaf8 }
  nav { width: 220px; background: #f0efeb; border-right: 1px solid #e2e0da; padding: 20px 14px }
  nav b { display: block; font-size: 15px; margin-bottom: 18px } nav div { padding: 7px 10px; border-radius: 6px; color: #555; font-size: 13px }
  nav div.on { background: #e4e2dc; color: #222 }
  main { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 28px 40px }
  .log { width: 100%; max-width: 760px; flex: 1 }
  .msg { background: #fff; border: 1px solid #e6e4de; border-radius: 12px; padding: 12px 16px; margin-bottom: 14px; color: #444 }
  .msg.me { background: #eef1f6; margin-left: 120px }
  .box { width: 100%; max-width: 760px; background: #fff; border: 1px solid #d9d6cf; border-radius: 16px; padding: 14px 16px; box-shadow: 0 2px 8px rgba(0,0,0,.05) }
  textarea { width: 100%; border: 0; outline: 0; resize: none; font: inherit; color: #1f2328; background: transparent }
  .send { display: flex; justify-content: flex-end } .send span { width: 32px; height: 32px; border-radius: 8px; background: #2f6fde }
</style>
<nav><b>AI チャット</b><div class="on">顧客対応メールの添削</div><div>議事録の要約</div><div>ログの調査</div></nav>
<main><div class="log">
  <div class="msg me">これから貼る文面を、丁寧な言い回しに直してください。</div>
  <div class="msg">承知しました。文面を貼り付けてください。</div>
</div>
<div class="box"><textarea id="ta" rows="7" placeholder="メッセージを入力"></textarea><div class="send"><span></span></div></div></main>`

export const SAMPLE = [
  '以下の顧客対応メールを丁寧に直してください。',
  '',
  '山田様',
  'ご登録の電話番号 090-1234-5678 宛にご連絡しましたが、つながりませんでした。',
  'お届け先：東京都千代田区千代田1-1',
  '返信先 support@acme.co.jp',
  '個人番号 1234-5678-9018',
].join('\n')
