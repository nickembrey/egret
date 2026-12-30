import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node } from 'prosemirror-model'
import { EditorState, TextSelection } from 'prosemirror-state'
import { paperFromForm } from '../../ui/designer/paper-from-form'
import { fitPasted } from '../../ui/designer/pasting'
import { schema } from '../../ui/designer/schema'
import { formOf, oneToThree } from '../support/forms'

/** A paper that draws a value n, with the cursor at the start of its question's words or of the
 * question's first choice. */
function cursorIn(kind: 'prompt' | 'option'): EditorState {
  const choices = { prompt: 'Which one?', options: ['this', 'that'], answer: '0' }
  const form = formOf({ kind: 'multiple-choice', ...choices }, oneToThree)
  const doc = paperFromForm(form, new WeakMap())
  let start = 0
  doc.descendants((node, place) => {
    if (!start && node.type.name === kind) start = place + 1
  })
  return EditorState.create({ doc, selection: TextSelection.create(doc, start) })
}

/** What three copied lines, two of which name a value, become where they are pasted. */
function pasteLines(state: EditorState): readonly Node[] {
  const lines = ['one', 'two [[n]]', '[[m]]'].map(line =>
    schema.node('paragraph', null, schema.text(line)),
  )
  const copied = schema.node('doc', null, lines)
  return fitPasted(copied.slice(1, copied.content.size - 1), state).content.content
}

/** Text as it is, and anything else by its kind: the place of a value is `value`. */
const partsOf = (nodes: readonly Node[]) => nodes.map(node => node.text ?? node.type.name)

test('lines pasted into a choice are a choice each', () => {
  const pasted = pasteLines(cursorIn('option'))
  assert.deepEqual(
    pasted.map(node => [node.type.name, partsOf(node.children)]),
    [
      ['option', ['one']],
      ['option', ['two ', 'value']],
      // The quiz has no value m, so this stays text.
      ['option', ['[[m]]']],
    ],
  )
})

test("lines pasted into a question's words are one line", () => {
  assert.deepEqual(partsOf(pasteLines(cursorIn('prompt'))), ['one two ', 'value', ' [[m]]'])
})
