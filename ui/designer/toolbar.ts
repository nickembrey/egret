/** The tools above the paper. */
import { toggleMark } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import { liftListItem, wrapInList } from 'prosemirror-schema-list'
import type { Command, EditorState } from 'prosemirror-state'
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
} from 'prosemirror-tables'
import { h } from '../shared/element'
import { addQuestion, addTable, insert, LINE_STYLES, lineStyleAt, move } from './blocks'
import type { OpenQuiz, Shown } from './open-quiz'
import { schema } from './schema'
import { type Tool, ToolButton } from './tool-button'
import { makeItVary } from './values'

const { nodes, marks } = schema

type MarkName = 'strong' | 'em' | 'code'
type ListName = 'bullet_list' | 'ordered_list'

const hasMark = (name: MarkName) => (state: EditorState) => {
  const { from, to, empty, $from } = state.selection
  return empty
    ? marks[name].isInSet(state.storedMarks ?? $from.marks()) !== undefined
    : state.doc.rangeHasMark(from, to, marks[name])
}

const isInList = (name: ListName) => (state: EditorState) =>
  state.selection.$from.depth > 1 && state.selection.$from.node(1).type.name === name

/** Makes a list of the lines, or lines of the list again. */
const toggleList =
  (name: ListName): Command =>
  (state, dispatch, view) =>
    isInList(name)(state)
      ? liftListItem(nodes.list_item)(state, dispatch, view)
      : wrapInList(nodes[name])(state, dispatch)

const markTool = (label: HTMLElement, name: string, mark: MarkName): Tool => ({
  label,
  name,
  command: toggleMark(marks[mark]),
  isOn: hasMark(mark),
})

const listTool = (label: string, name: string, list: ListName): Tool => ({
  label,
  name,
  command: toggleList(list),
  isOn: isInList(list),
})

const wordTools = (): Tool[] => [
  markTool(h('b', {}, 'B'), 'Bold', 'strong'),
  markTool(h('i', {}, 'I'), 'Italic', 'em'),
  markTool(h('code', {}, 'x;'), 'Code in a line', 'code'),
]

const BLOCK_TOOLS: Tool[] = [
  listTool('• List', 'List with dots', 'bullet_list'),
  listTool('1. List', 'List with numbers', 'ordered_list'),
  { label: 'Table', name: 'Add a table', command: addTable },
  {
    label: 'Line',
    name: 'Add a line across the paper',
    command: insert(() => nodes.rule.create()),
  },
]

const ORDER_TOOLS: Tool[] = [
  { label: '↑', name: 'Move this up', command: move(-1) },
  { label: '↓', name: 'Move this down', command: move(1) },
  { label: '↶', name: 'Undo', command: undo },
  { label: '↷', name: 'Redo', command: redo },
]

const QUESTION_TOOLS: Tool[] = [
  {
    label: 'Number',
    name: 'Add a question answered with a number',
    command: addQuestion('numeric'),
  },
  { label: 'Choices', name: 'Add a question with choices', command: addQuestion('choices') },
  {
    label: 'True or false',
    name: 'Add a true or false question',
    command: addQuestion('true_false'),
  },
]

const varyTool = (quiz: OpenQuiz): Tool => ({
  label: 'Make it change on every paper',
  name: 'Makes the selected number or words different on every paper, or puts a new number at the cursor',
  command: makeItVary(name => quiz.goToValue(name)),
})

const TABLE_TOOLS: Tool[] = [
  { label: 'Add a row', name: 'Add a row below', command: addRowAfter },
  { label: 'Add a column', name: 'Add a column to the right', command: addColumnAfter },
  { label: 'Remove row', name: 'Remove this row', command: deleteRow },
  { label: 'Remove column', name: 'Remove this column', command: deleteColumn },
  { label: 'Remove table', name: 'Remove the whole table', command: deleteTable },
]

export class Toolbar implements Shown {
  readonly element: HTMLElement
  readonly #quiz: OpenQuiz
  readonly #buttons: ToolButton[] = []
  readonly #lineStyle: HTMLSelectElement
  readonly #tableRow: HTMLElement

  constructor(quiz: OpenQuiz) {
    this.#quiz = quiz
    this.#lineStyle = lineStyleBox(quiz)
    this.#tableRow = h(
      'div',
      { class: 'row cells-row' },
      h('span', { class: 'quiet' }, 'This table:'),
      this.#buttonsOf(TABLE_TOOLS),
    )
    this.element = h(
      'div',
      { class: 'tools', role: 'toolbar', 'aria-label': 'Writing the quiz' },
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'set' }, this.#lineStyle, this.#buttonsOf(wordTools())),
        h('span', { class: 'set' }, this.#buttonsOf(BLOCK_TOOLS)),
        h('span', { class: 'set' }, this.#buttonsOf(ORDER_TOOLS)),
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'span',
          { class: 'set' },
          h('span', { class: 'quiet' }, 'Add a question:'),
          this.#buttonsOf(QUESTION_TOOLS),
        ),
        h('span', { class: 'set' }, this.#buttonsOf([varyTool(quiz)])),
      ),
      this.#tableRow,
    )
  }

  refresh(): void {
    const { state } = this.#quiz
    for (const button of this.#buttons) button.refresh()
    this.#lineStyle.value = lineStyleAt(state)
    this.#lineStyle.disabled = state.selection.$from.depth !== 1
    this.#tableRow.hidden = !isInTable(state)
  }

  #buttonsOf(tools: Tool[]): HTMLElement[] {
    const buttons = tools.map(tool => new ToolButton(this.#quiz, tool))
    this.#buttons.push(...buttons)
    return buttons.map(button => button.element)
  }
}

function lineStyleBox(quiz: OpenQuiz): HTMLSelectElement {
  const box: HTMLSelectElement = h(
    'select',
    {
      'aria-label': 'What this line is',
      onchange: () => quiz.run(LINE_STYLES[box.value as keyof typeof LINE_STYLES]),
    },
    Object.keys(LINE_STYLES).map(name => h('option', {}, name)),
  )
  return box
}
