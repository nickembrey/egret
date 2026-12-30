/** What typing and the keys do on the paper. */
import { baseKeymap, chainCommands, toggleMark } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import { liftListItem, splitListItem } from 'prosemirror-schema-list'
import type { Command, EditorState } from 'prosemirror-state'
import { addRowAfter, goToNextCell, isInTable } from 'prosemirror-tables'
import { move } from './blocks'
import { backspaceInQuestion, enterInQuestion } from './question-keys'
import { schema } from './schema'
import { valueNames, valuesOf } from './selection'

const { nodes, marks } = schema

const isInCode = (state: EditorState) => state.selection.$from.parent.type.spec.code === true

/** Goes to the table's next cell, in a new row after the last. */
const toNextCell: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false
  if (goToNextCell(1)(state, dispatch)) return true
  if (dispatch && view && addRowAfter(state, dispatch)) goToNextCell(1)(view.state, dispatch)
  return true
}

/** A new line in the same paragraph, which prints as one. Only a paragraph and a list's item have
 * such lines. */
const breakLine: Command = (state, dispatch) => {
  if (isInCode(state)) return false
  if (state.selection.$from.parent.type === nodes.paragraph && !isInTable(state) && dispatch) {
    dispatch(state.tr.insertText('\n').scrollIntoView())
  }
  return true
}

const indentCode: Command = (state, dispatch) => {
  if (!isInCode(state)) return false
  dispatch?.(state.tr.insertText('    '))
  return true
}

/** The Markdown that makes a list, a heading or a listing as it is typed. */
const BLOCK_RULES = [
  wrappingInputRule(/^\s*[-*]\s$/, nodes.bullet_list),
  wrappingInputRule(
    /^(\d+)\.\s$/,
    nodes.ordered_list,
    found => ({ start: Number(found[1]) }),
    (found, list) => list.childCount + (list.attrs.start as number) === Number(found[1]),
  ),
  textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, found => ({ depth: found[1]!.length })),
  textblockTypeInputRule(/^```$/, nodes.code_block),
]

/** A value named as it is in the quiz's text takes its place. */
const VALUE_RULE = new InputRule(
  /\[\[([A-Za-z][A-Za-z0-9_]*)\]\]$/,
  (state, found, start, end) => {
    const name = found[1]!
    if (!valueNames(state).has(name)) return null
    const value = nodes.value.create({ name }, null, state.selection.$from.marks())
    return state.tr.replaceWith(start, end, value)
  },
  { inCode: true, inCodeMark: true },
)

/** A question's own words take no straight quotation mark in a quiz whose papers are all the same
 * (src/quiz/editor/to-files.ts), so one that is typed there becomes a curly one. */
const takesNoStraightQuote = (state: EditorState) =>
  state.selection.$from.parent.type === nodes.prompt && !valuesOf(state).length

const QUOTE_RULES = [
  new InputRule(/(^|[\s([{])"$/, (state, found, start, end) =>
    takesNoStraightQuote(state) ? state.tr.insertText(`${found[1]}“`, start, end) : null,
  ),
  new InputRule(/"$/, (state, _found, start, end) =>
    takesNoStraightQuote(state) ? state.tr.insertText('”', start, end) : null,
  ),
]

export const keys = [
  inputRules({ rules: [...BLOCK_RULES, VALUE_RULE, ...QUOTE_RULES] }),
  keymap({
    'Mod-z': undo,
    'Shift-Mod-z': redo,
    'Mod-y': redo,
    'Mod-b': toggleMark(marks.strong),
    'Mod-i': toggleMark(marks.em),
    'Mod-e': toggleMark(marks.code),
    Enter: chainCommands(
      enterInQuestion,
      toNextCell,
      splitListItem(nodes.list_item),
      liftListItem(nodes.list_item),
    ),
    'Shift-Enter': breakLine,
    Backspace: chainCommands(undoInputRule, backspaceInQuestion),
    Tab: chainCommands(toNextCell, indentCode),
    'Shift-Tab': goToNextCell(-1),
    'Alt-ArrowUp': move(-1),
    'Alt-ArrowDown': move(1),
  }),
  keymap(baseKeymap),
]
