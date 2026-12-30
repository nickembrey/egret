/** What the cursor or the selection is in, on the paper that is edited. */
import type { Node } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import type { FormValue } from '../../src/quiz/editor/form'
import { isQuestion } from './schema'

/** A block of the paper with its place. */
export interface Placed {
  node: Node
  pos: number
}

/** The values the quiz's papers draw. */
export const valuesOf = (state: EditorState) => state.doc.attrs.values as FormValue[]

export const valueNames = (state: EditorState) => new Set(valuesOf(state).map(value => value.name))

/** The blocks of the paper that the selection stands in, from the start of the first to the end of
 * the last. */
export function selectedBlocks({ selection: { $from, $to } }: EditorState): {
  from: number
  to: number
} {
  return { from: $from.depth ? $from.before(1) : $from.pos, to: $to.depth ? $to.after(1) : $to.pos }
}

/** The question the selection stands in. */
export function questionAt(state: EditorState): Placed | null {
  const { from } = selectedBlocks(state)
  const node = state.doc.nodeAt(from)
  return node && isQuestion(node.type.name) && state.selection.to > from
    ? { node, pos: from }
    : null
}

export function questionWithId(doc: Node, id: string): Placed | null {
  let found: Placed | null = null
  doc.forEach((node, pos) => {
    if (isQuestion(node.type.name) && node.attrs.id === id) found = { node, pos }
  })
  return found
}
