// テストページ用のエディタ。実サイトと同じライブラリ（ProseMirror・Quill）を素のまま載せる。
import { schema } from 'prosemirror-schema-basic'
import { EditorState } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import Quill from 'quill'

const pm = new EditorView(document.getElementById('pm')!, {
  state: EditorState.create({ schema }),
})
pm.dom.id = 'pm-editor'

const quill = new Quill('#quill')

// テストから中身を読むための口
Object.assign(window, {
  __pmText: () => pm.state.doc.textBetween(0, pm.state.doc.content.size, '\n'),
  __quillText: () => quill.getText(),
})
