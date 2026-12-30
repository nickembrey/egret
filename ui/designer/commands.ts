import { baseKeymap, chainCommands, setBlockType } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import { Fragment, Slice, type Node } from 'prosemirror-model'
import { liftListItem, splitListItem } from 'prosemirror-schema-list'
import { Plugin, Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { addRowAfter, goToNextCell, isInTable } from 'prosemirror-tables'
import { toggleMark } from 'prosemirror-commands'
import { printed, words, type Value } from './convert'
import { isQuestion, schema } from './schema'

const { nodes } = schema
export const valuesOf = (state: EditorState) => state.doc.attrs.values as Value[]
const names = (state: EditorState) => new Set(valuesOf(state).map(value => value.name))

/** The blocks of the paper that the selection stands in, from the start of the first to the end of
 * the last. */
function span({ selection: { $from, $to } }: EditorState): { from: number; to: number } {
  return { from: $from.depth ? $from.before(1) : $from.pos, to: $to.depth ? $to.after(1) : $to.pos }
}
/** The question the selection stands in, with its place. */
export function questionAt(state: EditorState): { node: Node; pos: number } | null {
  const { from } = span(state)
  const node = state.doc.nodeAt(from)
  return node && isQuestion(node.type.name) && state.selection.to > from
    ? { node, pos: from }
    : null
}

/** Puts a block after the one the cursor is in, or in the place of an empty line. */
export const insert =
  (make: () => Node): Command =>
  (state, dispatch) => {
    const { from, to } = span(state)
    const here = to > from ? state.doc.nodeAt(from)! : null
    const instead =
      here?.type === nodes.paragraph && !here.childCount && from + here.nodeSize === to
    const at = instead ? from : to
    if (dispatch) {
      const tr = instead ? state.tr.replaceWith(from, to, make()) : state.tr.insert(to, make())
      dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView())
    }
    return true
  }
const freshId = (doc: Node): string => {
  const taken = new Set<string>()
  doc.forEach(node => {
    if (isQuestion(node.type.name)) taken.add(node.attrs.id as string)
  })
  let number = taken.size + 1
  while (taken.has(`q${number}`)) number++
  return `q${number}`
}
export const addQuestion =
  (kind: 'numeric' | 'choices' | 'true_false'): Command =>
  (state, dispatch, view) =>
    insert(() =>
      nodes[kind].create({ id: freshId(state.doc) }, [
        nodes.prompt.create(),
        ...(kind === 'choices' ? [nodes.option.create(), nodes.option.create()] : []),
      ]),
    )(state, dispatch, view)
export const addTable: Command = insert(() =>
  nodes.table.create(
    null,
    [0, 1, 2].map(row =>
      nodes.table_row.create(
        null,
        [0, 1].map(() =>
          nodes[row ? 'table_cell' : 'table_header'].create(null, nodes.paragraph.create()),
        ),
      ),
    ),
  ),
)

/** Moves the blocks the selection stands in over the one before or after them. That one is what is
 * moved, so the selection stays where it is in them. */
export const move =
  (by: -1 | 1): Command =>
  (state, dispatch) => {
    const { from, to } = span(state)
    const $edge = state.doc.resolve(by < 0 ? from : to)
    const beside = by < 0 ? $edge.nodeBefore : $edge.nodeAfter
    // The empty line that ends the paper stays at its end.
    if (
      from === to ||
      !beside ||
      (by > 0 && !printed(beside) && to + beside.nodeSize === state.doc.content.size) ||
      from === state.doc.content.size - 2
    ) {
      return false
    }
    if (dispatch) {
      dispatch(
        (by < 0
          ? state.tr.delete(from - beside.nodeSize, from).insert(to - beside.nodeSize, beside)
          : state.tr.delete(to, to + beside.nodeSize).insert(from, beside)
        ).scrollIntoView(),
      )
    }
    return true
  }
export const removeQuestion: Command = (state, dispatch) => {
  const found = questionAt(state)
  if (found && dispatch) {
    const tr = state.tr.delete(found.pos, found.pos + found.node.nodeSize)
    dispatch(tr.setSelection(Selection.near(tr.doc.resolve(found.pos), -1)))
  }
  return !!found
}
/** An empty line above the question, to write what stands over it. */
export const lineAbove: Command = (state, dispatch) => {
  const found = questionAt(state)
  if (found && dispatch) {
    const tr = state.tr.insert(found.pos, nodes.paragraph.create())
    dispatch(tr.setSelection(TextSelection.create(tr.doc, found.pos + 1)).scrollIntoView())
  }
  return !!found
}
/** Reads what Egret could not print as plain words, just as they are. */
export const asWords =
  (pos: number): Command =>
  (state, dispatch) => {
    const node = state.doc.nodeAt(pos)
    if (node?.type !== nodes.refused) return false
    if (dispatch) {
      dispatch(
        state.tr.replaceWith(
          pos,
          pos + node.nodeSize,
          nodes.paragraph.create(null, words(node.textContent, names(state))),
        ),
      )
    }
    return true
  }

/** Enter in a question: from its words to its first choice, from a choice to the next, and out of
 * the last when it is empty. */
const enter: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  const place = $from.parent.type
  if (place !== nodes.prompt && place !== nodes.option) return false
  if (!dispatch || !$from.sameParent($to)) return true
  const question = $from.node(1)
  const last = $from.index(1) === question.childCount - 1
  const tr = state.tr
  if (place === nodes.prompt && question.type === nodes.choices) {
    dispatch(tr.setSelection(TextSelection.create(tr.doc, $from.after(2) + 1)).scrollIntoView())
    return true
  }
  const next = last ? null : question.child($from.index(1) + 1)
  // An empty choice already waiting below is the one to write next.
  if (
    place === nodes.option &&
    next &&
    (!$from.parent.childCount || (!next.childCount && $to.parentOffset === $to.parent.content.size))
  ) {
    if (!state.selection.empty) tr.deleteSelection()
    dispatch(
      tr
        .setSelection(TextSelection.create(tr.doc, tr.mapping.map($from.after(2)) + 1))
        .scrollIntoView(),
    )
    return true
  }
  if (place === nodes.option && !(last && !$from.parent.childCount)) {
    if ($from.parent.childCount && !$to.parentOffset) {
      tr.insert($from.before(2), nodes.option.create())
    } else {
      tr.deleteSelection()
      tr.split(tr.selection.from, 1, [{ type: nodes.option, attrs: { right: false } }])
    }
    dispatch(tr.scrollIntoView())
    return true
  }
  if (place === nodes.option && question.childCount > 3) tr.delete($from.before(2), $from.after(2))
  const below = tr.mapping.map($from.after(1))
  const after = tr.doc.nodeAt(below)
  if (!(after?.type === nodes.paragraph && !after.childCount)) {
    tr.insert(below, nodes.paragraph.create())
  }
  dispatch(tr.setSelection(TextSelection.create(tr.doc, below + 1)).scrollIntoView())
  return true
}
/** Backspace at the start of a question's words, or of a choice: takes away what is empty, and
 * never runs a choice into the question. */
const back: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  const place = $from.parent.type
  if (!empty || $from.parentOffset || (place !== nodes.prompt && place !== nodes.option)) {
    return false
  }
  const question = $from.node(1)
  const blank = !$from.parent.childCount
  if (place === nodes.option) {
    if (!blank) return $from.index(1) === 1
    if (question.childCount > 3 && dispatch) {
      const tr = state.tr.delete($from.before(2), $from.after(2))
      dispatch(tr.setSelection(Selection.near(tr.doc.resolve($from.before(2)), -1)))
    }
    return true
  }
  let filled = false
  question.forEach(inner => {
    filled ||= inner.childCount > 0
  })
  if (!filled && dispatch) {
    const tr = state.tr.replaceWith($from.before(1), $from.after(1), nodes.paragraph.create())
    dispatch(tr.setSelection(TextSelection.create(tr.doc, $from.before(1) + 1)))
  }
  return true
}
const inCode = (state: EditorState) => state.selection.$from.parent.type.spec.code === true
const nextCell: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false
  if (goToNextCell(1)(state, dispatch)) return true
  if (dispatch && view && addRowAfter(state, dispatch)) goToNextCell(1)(view.state, dispatch)
  return true
}
/** A new line in the same paragraph, which prints as one. Only a paragraph and a list's item have
 * such lines. */
const line: Command = (state, dispatch) => {
  const { $from } = state.selection
  if (inCode(state)) return false
  if ($from.parent.type === nodes.paragraph && !isInTable(state) && dispatch) {
    dispatch(state.tr.insertText('\n').scrollIntoView())
  }
  return true
}

const straight = (state: EditorState) =>
  state.selection.$from.parent.type === nodes.prompt && !valuesOf(state).length
export const keys = [
  inputRules({
    rules: [
      wrappingInputRule(/^\s*[-*]\s$/, nodes.bullet_list),
      wrappingInputRule(
        /^(\d+)\.\s$/,
        nodes.ordered_list,
        found => ({ start: Number(found[1]) }),
        (found, node) => node.childCount + (node.attrs.start as number) === Number(found[1]),
      ),
      textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, found => ({ depth: found[1]!.length })),
      textblockTypeInputRule(/^```$/, nodes.code_block),
      // A value named as it is in the quiz's text takes its place.
      new InputRule(
        /\[\[([A-Za-z][A-Za-z0-9_]*)\]\]$/,
        (state, found, start, end) =>
          names(state).has(found[1]!)
            ? state.tr.replaceWith(
                start,
                end,
                nodes.value.create({ name: found[1] }, null, state.selection.$from.marks()),
              )
            : null,
        { inCode: true, inCodeMark: true },
      ),
      // A question's own words take no straight quotation mark in a quiz whose papers are all the
      // same (src/quiz/editor/to-files.ts).
      new InputRule(/(^|[\s([{])"$/, (state, found, start, end) =>
        straight(state) ? state.tr.insertText(`${found[1]}“`, start, end) : null,
      ),
      new InputRule(/"$/, (state, _found, start, end) =>
        straight(state) ? state.tr.insertText('”', start, end) : null,
      ),
    ],
  }),
  keymap({
    'Mod-z': undo,
    'Shift-Mod-z': redo,
    'Mod-y': redo,
    'Mod-b': toggleMark(schema.marks.strong),
    'Mod-i': toggleMark(schema.marks.em),
    'Mod-e': toggleMark(schema.marks.code),
    Enter: chainCommands(
      enter,
      nextCell,
      splitListItem(nodes.list_item),
      liftListItem(nodes.list_item),
    ),
    'Shift-Enter': line,
    Backspace: chainCommands(undoInputRule, back),
    Tab: chainCommands(nextCell, (state, dispatch) => {
      if (!inCode(state)) return false
      dispatch?.(state.tr.insertText('    '))
      return true
    }),
    'Shift-Tab': goToNextCell(-1),
    'Alt-ArrowUp': move(-1),
    'Alt-ArrowDown': move(1),
  }),
  keymap(baseKeymap),
]
/** What a line is: words, a heading, a smaller one, or program code. */
export const STYLES = {
  Text: setBlockType(nodes.paragraph),
  Heading: setBlockType(nodes.heading, { depth: 2 }),
  'Small heading': setBlockType(nodes.heading, { depth: 3 }),
  'Program code': setBlockType(nodes.code_block),
}
export function styleAt({ selection: { $from } }: EditorState): keyof typeof STYLES {
  const { type, attrs } = $from.parent
  return type === nodes.heading
    ? attrs.depth <= 2
      ? 'Heading'
      : 'Small heading'
    : type === nodes.code_block
      ? 'Program code'
      : 'Text'
}

/** Keeps a paper whole however it is changed: every question has an id of its own and at most one
 * right choice, and an empty line ends the paper, so there is always a place to go on writing. */
export const whole = new Plugin({
  appendTransaction(changes, _before, state) {
    if (!changes.some(change => change.docChanged)) return null
    const tr = state.tr
    const seen = new Set<string>()
    state.doc.forEach((node, pos) => {
      if (!isQuestion(node.type.name)) return
      let id = node.attrs.id as string
      if (!id || seen.has(id)) {
        id = freshId(tr.doc)
        tr.setNodeAttribute(pos, 'id', id).setNodeAttribute(pos, 'kept', null)
      }
      seen.add(id)
      let right = false
      node.forEach((option, offset) => {
        if (option.attrs.right) {
          if (right) tr.setNodeAttribute(pos + 1 + offset, 'right', false)
          right = true
        }
      })
    })
    if (state.doc.lastChild!.type !== nodes.paragraph || state.doc.lastChild!.childCount) {
      tr.insert(tr.doc.content.size, nodes.paragraph.create())
    }
    return tr.docChanged ? tr : null
  },
})

/** Fits what is pasted to where it goes. A question's words and a cell are one line; lines pasted
 * into a choice are a choice each. */
export function fitted(slice: Slice, state: EditorState): Slice {
  const known = names(state)
  const placed = (content: Fragment): Fragment => {
    const out: Node[] = []
    content.forEach(node => {
      if (node.isText) out.push(...words(node.text!, known, node.marks))
      else out.push(node.isLeaf ? node : node.copy(placed(node.content)))
    })
    return Fragment.fromArray(out)
  }
  const { $from } = state.selection
  const place = $from.parent.type
  const single =
    place === nodes.prompt ||
    place === nodes.option ||
    (place === nodes.paragraph && isInTable(state))
  const lines: Node[][] = []
  let more = false
  slice.content.descendants(node => {
    if (isQuestion(node.type.name)) more = true
    if (node.isTextblock) {
      const line: Node[] = []
      node.forEach(inner => {
        line.push(inner)
      })
      lines.push(line)
    }
    return !node.isTextblock
  })
  if (!single || more || lines.length < 2) {
    return new Slice(placed(slice.content), slice.openStart, slice.openEnd)
  }
  const bare = (line: Node[]) =>
    line.map(node => (place === nodes.paragraph ? node : node.mark([])))
  if (place === nodes.option) {
    return new Slice(
      placed(
        Fragment.fromArray(
          lines.filter(line => line.length).map(line => nodes.option.create(null, bare(line))),
        ),
      ),
      1,
      1,
    )
  }
  return new Slice(
    placed(
      Fragment.fromArray(
        lines.flatMap((line, index) => [
          ...(index && line.length ? [schema.text(' ')] : []),
          ...bare(line),
        ]),
      ),
    ),
    0,
    0,
  )
}
/** Copied pages break their lines wherever they like; only a marked break is one. */
export const pastedHtml = (html: string): string =>
  /<pre[\s>]/i.test(html)
    ? html
    : html.replace(/\s*[\r\n]+\s*/g, ' ').replace(/<br\b[^>]*>/gi, '\n')
