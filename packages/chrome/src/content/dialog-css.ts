// ダイアログの CSS。Shadow DOM の中だけに効く。サイトのフォントや色は継承しない（:host で all: initial）。
export const DIALOG_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.overlay {
  --bg: #ffffff; --fg: #1f2328; --muted: #59636e; --line: #d1d9e0; --soft: #f6f8fa;
  --accent: #1f6feb; --accent-fg: #ffffff; --strong: #cf222e; --normal: #9a6700; --weak: #59636e;
  --mark-bg: #1f2328; --mark-fg: #ffffff;
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(15, 18, 22, 0.55); padding: 16px;
  font: 14px/1.6 system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif;
  color: var(--fg); -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .overlay {
    --bg: #161b22; --fg: #e6edf3; --muted: #9198a1; --line: #30363d; --soft: #0d1117;
    --accent: #2f81f7; --strong: #ff7b72; --normal: #d29922; --weak: #9198a1;
    --mark-bg: #e6edf3; --mark-fg: #0d1117;
  }
}
.panel {
  width: min(640px, 100%); max-height: min(80vh, 720px); display: flex; flex-direction: column;
  background: var(--bg); border: 1px solid var(--line); border-radius: 12px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.3); overflow: hidden;
  border-top: 4px solid var(--normal);
}
.panel.tone-strong, .panel.tone-error { border-top-color: var(--strong); }
.head { display: flex; align-items: center; gap: 10px; padding: 16px 20px 4px; }
.brand {
  font: 600 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.04em;
  padding: 4px 6px; border-radius: 4px; background: var(--mark-bg); color: var(--mark-fg);
}
.title { margin: 0; font-size: 16px; font-weight: 700; }
.body { padding: 4px 20px 8px; overflow: auto; }
.desc { margin: 8px 0 12px; color: var(--fg); }
.notice { margin: -4px 0 12px; font-size: 13px; color: var(--muted); }
.group { border: 1px solid var(--line); border-radius: 8px; background: var(--soft); margin-bottom: 8px; overflow: hidden; }
.group-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px; }
.group-head .kind { margin: 0; font-size: 14px; }
.items { list-style: none; margin: 0; padding: 0; }
.item { border-top: 1px solid var(--line); padding: 6px 12px 8px 40px; }
.label { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; font-weight: 600; }
.more {
  display: block; width: 100%; border: 0; border-top: 1px solid var(--line); background: transparent;
  color: var(--accent); font: inherit; font-size: 13px; padding: 6px 12px; cursor: pointer; text-align: left;
}
.more:hover { text-decoration: underline; }
.more:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.level {
  display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
  font-size: 11px; font-weight: 700; color: #fff; background: var(--normal);
}
.level-strong .level { background: var(--strong); }
.level-weak .level { background: var(--weak); }
.kind-keep { font-weight: 600; }
.kind { font-weight: 600; }
.hint { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); font-size: 12px; }
.count { color: var(--muted); font-size: 12px; }
.keep { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); cursor: pointer; }
.keep input { margin: 0; accent-color: var(--accent); }
.ctx {
  margin-top: 6px; font-size: 13px; color: var(--muted); white-space: pre-wrap; word-break: break-all;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Hiragino Sans", monospace;
}
.ctx-mark { background: var(--mark-bg); color: var(--mark-fg); border-radius: 3px; padding: 0 3px; font-weight: 600; }
.kept .ctx-mark { background: transparent; color: var(--strong); outline: 1px dashed var(--strong); }
.item.kept .label::after, .group.kept > .group-head .kind::after { content: "（伏せない）"; font-weight: 400; color: var(--strong); }
.foot { padding: 12px 20px 16px; border-top: 1px solid var(--line); }
.note { margin: 0 0 10px; font-size: 12px; color: var(--muted); }
.actions { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.btn {
  display: inline-flex; align-items: center; gap: 8px; font: inherit; font-weight: 600;
  padding: 7px 14px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer;
}
.btn:hover { background: var(--soft); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
.btn.primary:hover { filter: brightness(1.08); }
.btn.danger { color: var(--strong); }
.btn:focus-visible, .keep input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.btn.primary:focus-visible { outline-color: var(--fg); }
kbd {
  font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; padding: 2px 4px; border-radius: 3px;
  border: 1px solid currentColor; opacity: 0.75;
}
`
