/** What the tools do to the blocks of the paper: they add, move, remove and restyle them. */
import { setBlockType } from 'prosemirror-commands'
import type { Node } from 'prosemirror-model'
import { Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { isPrinted } from './form-from-paper'
import { textWithValues } from './paper-from-form'
import { isQuestion, schema } from './schema'
import { questionAt, selectedBlocks, valueNames } from './selection'

const { nodes } = schema

/** Puts a block after the one the cursor is in, or in the place of an empty line. */
export const insert =
  (make: () => Node): Command =>
  (state, dispatch) => {
    const { from, to } = selectedBlocks(state)
    const here = to > from ? state.doc.nodeAt(from)! : null
    const isEmptyLine =
      here?.type === nodes.paragraph && !here.childCount && from + here.nodeSize === to
    if (dispatch) {
      const tr = isEmptyLine ? state.tr.replaceWith(from, to, make()) : state.tr.insert(to, make())
      const at = isEmptyLine ? from : to
      dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView())
    }
    return true
  }

/** An id no question of the paper has: q1, q2 and so on. */
export function unusedId(doc: Node): string {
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
      nodes[kind].create({ id: unusedId(state.doc) }, [
        nodes.prompt.create(),
        ...(kind === 'choices' ? [nodes.option.create(), nodes.option.create()] : []),
      ]),
    )(state, dispatch, view)

/** Adds a table of a heading and two rows, two columns wide. */
export const addTable: Command = insert(() => {
  const row = (cell: 'table_header' | 'table_cell') =>
    nodes.table_row.create(
      null,
      [1, 2].map(() => nodes[cell].create(null, nodes.paragraph.create())),
    )
  return nodes.table.create(null, [row('table_header'), row('table_cell'), row('table_cell')])
})

/** Moves the blocks the selection stands in over the one before or after them. That one is what is
 * moved, so the selection stays where it is in them. */
export const move =
  (by: -1 | 1): Command =>
  (state, dispatch) => {
    const { from, to } = selectedBlocks(state)
    const $edge = state.doc.resolve(by < 0 ? from : to)
    const beside = by < 0 ? $edge.nodeBefore : $edge.nodeAfter
    const end = state.doc.content.size
    // The empty line that ends the paper stays at its end.
    const isLastLine = from === end - 2
    if (from === to || !beside || isLastLine) return false
    if (by > 0 && !isPrinted(beside) && to + beside.nodeSize === end) return false
    if (dispatch) {
      const tr =
        by < 0
          ? state.tr.delete(from - beside.nodeSize, from).insert(to - beside.nodeSize, beside)
          : state.tr.delete(to, to + beside.nodeSize).insert(from, beside)
      dispatch(tr.scrollIntoView())
    }
    return true
  }

export const removeQuestion: Command = (state, dispatch) => {
  const found = questionAt(state)
  if (found && dispatch) {
    const tr = state.tr.delete(found.pos, found.pos + found.node.nodeSize)
    dispatch(tr.setSelection(Selection.near(tr.doc.resolve(found.pos), -1)))
  }
  return found !== null
}

/** Puts an empty line above the question, to write what stands over it. */
export const addLineAbove: Command = (state, dispatch) => {
  const found = questionAt(state)
  if (found && dispatch) {
    const tr = state.tr.insert(found.pos, nodes.paragraph.create())
    dispatch(tr.setSelection(TextSelection.create(tr.doc, found.pos + 1)).scrollIntoView())
  }
  return found !== null
}

/** Makes plain words of the block at this place, which Egret cannot print as it is written. */
export const printAsWords =
  (pos: number): Command =>
  (state, dispatch) => {
    const node = state.doc.nodeAt(pos)
    if (node?.type !== nodes.refused) return false
    const words = textWithValues(node.textContent, valueNames(state))
    dispatch?.(state.tr.replaceWith(pos, pos + node.nodeSize, nodes.paragraph.create(null, words)))
    return true
  }

/** What a line can be. */
export const LINE_STYLES = {
  Text: setBlockType(nodes.paragraph),
  Heading: setBlockType(nodes.heading, { depth: 2 }),
  'Small heading': setBlockType(nodes.heading, { depth: 3 }),
  'Program code': setBlockType(nodes.code_block),
}

export function lineStyleAt({ selection: { $from } }: EditorState): keyof typeof LINE_STYLES {
  const { type, attrs } = $from.parent
  if (type === nodes.heading) return attrs.depth <= 2 ? 'Heading' : 'Small heading'
  return type === nodes.code_block ? 'Program code' : 'Text'
}
