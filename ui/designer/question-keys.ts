/** Enter and Backspace in the words of a question and in its choices. */
import type { Node } from 'prosemirror-model'
import {
  Selection,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction,
} from 'prosemirror-state'
import { schema } from './schema'

const { nodes } = schema

/** Enter in a question: from its words to its first choice, from a choice to the next, and out of
 * the last when it is empty. */
export const enterInQuestion: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  const place = $from.parent.type
  if (place !== nodes.prompt && place !== nodes.option) return false
  if (!dispatch || !$from.sameParent($to)) return true
  const question = $from.node(1)
  if (place === nodes.prompt) {
    dispatch(
      question.type === nodes.choices ? toFirstChoice(state) : outOfQuestion(state, state.tr),
    )
    return true
  }
  const isLast = $from.index(1) === question.childCount - 1
  const isEmpty = !$from.parent.childCount
  if (!isLast && nextIsTheOneToWrite(state)) {
    dispatch(toNextChoice(state))
  } else if (!isLast || !isEmpty) {
    dispatch(withNewChoice(state))
  } else {
    // A question keeps at least two choices.
    const tr = question.childCount > 3 ? withoutChoice(state) : state.tr
    dispatch(outOfQuestion(state, tr))
  }
  return true
}

const toFirstChoice = ({ tr, selection: { $from } }: EditorState) =>
  tr.setSelection(TextSelection.create(tr.doc, $from.after(2) + 1)).scrollIntoView()

/** Whether the choice below is the one to write next: this one is empty, or that one is and the
 * cursor is at the end of this. */
function nextIsTheOneToWrite({ selection: { $from, $to } }: EditorState): boolean {
  const next = $from.node(1).child($from.index(1) + 1)
  const isAtEnd = $to.parentOffset === $to.parent.content.size
  return !$from.parent.childCount || (!next.childCount && isAtEnd)
}

function toNextChoice({ tr, selection }: EditorState): Transaction {
  const below = selection.$from.after(2)
  if (!selection.empty) tr.deleteSelection()
  return tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(below) + 1)).scrollIntoView()
}

/** A new choice above this one when the cursor is at its start, and otherwise below it, with what
 * stands after the cursor. */
function withNewChoice({ tr, selection: { $from, $to } }: EditorState): Transaction {
  if ($from.parent.childCount && !$to.parentOffset) {
    tr.insert($from.before(2), nodes.option.create())
  } else {
    tr.deleteSelection()
    tr.split(tr.selection.from, 1, [{ type: nodes.option, attrs: { right: false } }])
  }
  return tr.scrollIntoView()
}

const withoutChoice = ({ tr, selection: { $from } }: EditorState) =>
  tr.delete($from.before(2), $from.after(2))

/** The cursor in the empty line below the question, which is made when there is none. */
function outOfQuestion({ selection: { $from } }: EditorState, tr: Transaction): Transaction {
  const below = tr.mapping.map($from.after(1))
  const after = tr.doc.nodeAt(below)
  if (after?.type !== nodes.paragraph || after.childCount) {
    tr.insert(below, nodes.paragraph.create())
  }
  return tr.setSelection(TextSelection.create(tr.doc, below + 1)).scrollIntoView()
}

/** Backspace at the start of a question's words, or of a choice: takes away what is empty, and
 * never runs a choice into the question. */
export const backspaceInQuestion: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  const place = $from.parent.type
  if (!empty || $from.parentOffset) return false
  if (place === nodes.option) return backspaceInChoice(state, dispatch)
  if (place !== nodes.prompt) return false
  if (dispatch && isBlank($from.node(1))) {
    const tr = state.tr.replaceWith($from.before(1), $from.after(1), nodes.paragraph.create())
    dispatch(tr.setSelection(TextSelection.create(tr.doc, $from.before(1) + 1)))
  }
  return true
}

const backspaceInChoice: Command = (state, dispatch) => {
  const { $from } = state.selection
  const isFirst = $from.index(1) === 1
  if ($from.parent.childCount) return isFirst
  if (dispatch && $from.node(1).childCount > 3) {
    const tr = withoutChoice(state)
    dispatch(tr.setSelection(Selection.near(tr.doc.resolve($from.before(2)), -1)))
  }
  return true
}

/** Whether nothing is written in a question or any of its choices. */
const isBlank = (question: Node) => question.children.every(inner => !inner.childCount)
