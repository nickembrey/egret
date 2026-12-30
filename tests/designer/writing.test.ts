import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState, type Command, type Transaction } from 'prosemirror-state'
import { addLineAbove, addQuestion, insert, move } from '../../ui/designer/blocks'
import { formFromPaper } from '../../ui/designer/form-from-paper'
import { keepWhole } from '../../ui/designer/keep-whole'
import { keys } from '../../ui/designer/keys'
import { paperFromForm } from '../../ui/designer/paper-from-form'
import { oneToThree } from '../support/forms'

const KEY_CODES = { Enter: 13, Backspace: 8 }

/** A paper with nothing on it, to be written on as in the designer: `type` types words, `press`
 * presses a key, and `run` uses a tool. */
function emptyPaper() {
  const form = { title: 'T', questions: [], end: [], values: oneToThree }
  const doc = paperFromForm(form, new WeakMap())
  let state = EditorState.create({ doc, plugins: [...keys, keepWhole] })
  const dispatch = (change: Transaction) => {
    state = state.apply(change)
  }
  const type = (text: string) => dispatch(state.tr.insertText(text))
  const run = (command: Command) => assert.ok(command(state, dispatch))
  const press = (key: keyof typeof KEY_CODES) => {
    const held = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }
    const event = { key, keyCode: KEY_CODES[key], ...held } as never
    const view = { state, dispatch } as never
    const isTaken = state.plugins.some(plugin =>
      plugin.props.handleKeyDown?.call(plugin, view, event),
    )
    assert.ok(isTaken)
  }
  /** Each block as its kind, its id when it is a question, and what each of its parts says. */
  const blocks = () =>
    state.doc.children.map(({ type: kind, attrs, textContent, children }) => {
      const id = attrs.id ? `:${attrs.id}` : ''
      const parts = children.map(part => part.textContent).join('|')
      return `${kind.name}${id}${textContent ? `(${parts})` : ''}`
    })
  const lineWithCursor = () => state.selection.$from.parent.textContent
  return { type, run, press, blocks, lineWithCursor, doc: () => state.doc }
}

/** A paper with a question of three choices between two lines, the cursor at the end of the second.
 */
function paperWithChoices() {
  const paper = emptyPaper()
  paper.type('Read this.')
  paper.run(addQuestion('choices'))
  paper.type('Which one?')
  for (const choice of ['this', 'that', 'it']) {
    paper.press('Enter')
    paper.type(choice)
  }
  paper.press('Enter')
  paper.press('Enter')
  paper.type('After.')
  return paper
}

/** The same with a second question below, and the cursor in a line put above that one. */
function paperWithTwoQuestions() {
  const paper = paperWithChoices()
  paper.run(addQuestion('numeric'))
  paper.type('How many?')
  paper.run(addLineAbove)
  paper.type('Before it.')
  return paper
}

test('Enter goes from choice to choice, adds one after the last, and leaves an empty last one', () => {
  // The question began with two choices. An empty line always ends the paper, to go on writing in.
  assert.deepEqual(paperWithChoices().blocks(), [
    'paragraph(Read this.)',
    'choices:q1(Which one?|this|that|it)',
    'paragraph(After.)',
    'paragraph',
  ])
})

test('a new question comes after the line with the cursor, and a line can be put above it', () => {
  assert.deepEqual(paperWithTwoQuestions().blocks().slice(2), [
    'paragraph(After.)',
    'paragraph(Before it.)',
    'numeric:q2(How many?)',
    'paragraph',
  ])
})

test('a line moved up changes places with the one above it, and the cursor stays in it', () => {
  const paper = paperWithTwoQuestions()
  paper.run(move(-1))
  assert.deepEqual(paper.blocks().slice(2, 4), ['paragraph(Before it.)', 'paragraph(After.)'])
  assert.equal(paper.lineWithCursor(), 'Before it.')
})

test('a question copied on the same paper is another question, with an id of its own', () => {
  const paper = paperWithTwoQuestions()
  const first = paper.doc().child(1)
  paper.run(insert(() => first))
  const { questions } = formFromPaper(paper.doc(), new WeakMap())
  assert.deepEqual(
    questions.map(question => question.id),
    ['q1', 'q3', 'q2'],
  )
})

test('Backspace in a question with nothing in it puts an empty line in its place', () => {
  const paper = paperWithChoices()
  paper.run(addQuestion('true_false'))
  const before = paper.blocks()
  assert.ok(before.includes('true_false:q2'))
  paper.press('Backspace')
  assert.deepEqual(
    paper.blocks(),
    before.map(block => (block === 'true_false:q2' ? 'paragraph' : block)),
  )
})

test('of several choices marked right only the first stays so', () => {
  const paper = paperWithChoices()
  paper.run((state, dispatch) => {
    const marked = state.tr
    state.doc.descendants((node, place) => {
      if (['that', 'it'].includes(node.textContent)) marked.setNodeAttribute(place, 'right', true)
      return !node.isTextblock
    })
    dispatch!(marked)
    return true
  })
  const { questions } = formFromPaper(paper.doc(), new WeakMap())
  assert.equal(questions[0]!.answer, '1')
})
