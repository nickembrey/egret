/** Says on the paper where its pages begin, and marks the question in hand. */
import type { Node } from 'prosemirror-model'
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Preview } from '../../src/course/preview'
import { h } from '../shared/element'
import { isPrinted } from './form-from-paper'
import { questionAt } from './selection'

type Pages = Pick<Preview, 'blocks' | 'turns'>

/** Holds the marks at the turns of the pages, which move along with the words around them. */
export const pageTurns: Plugin<DecorationSet> = new Plugin<DecorationSet>({
  state: {
    init: () => DecorationSet.empty,
    apply(tr, marks) {
      const pages = tr.getMeta(pageTurns) as Pages | undefined
      return pages ? marksOf(pages, tr.doc) : marks.map(tr.mapping, tr.doc)
    },
  },
  props: {
    decorations(state) {
      const marks = pageTurns.getState(state)!
      const question = questionAt(state)
      if (!question) return marks
      const { pos, node } = question
      return marks.add(state.doc, [Decoration.node(pos, pos + node.nodeSize, { class: 'on' })])
    },
  },
})

/** Marks where the pages begin on the paper as it was printed last. */
export const showPages = (state: EditorState, pages: Pages): Transaction =>
  state.tr.setMeta(pageTurns, pages).setMeta('addToHistory', false)

function marksOf({ blocks, turns }: Pages, doc: Node): DecorationSet {
  const places: number[] = []
  doc.forEach((node, pos) => {
    if (isPrinted(node)) places.push(pos)
  })
  // While the paper on show is not the one the pages were counted of, nothing is said of them.
  if (places.length !== blocks) return DecorationSet.empty
  const marks = turns.map(({ block, within }, index) => {
    const mark = () =>
      h(
        'div',
        { class: 'turn', contenteditable: 'false' },
        `Page ${index + 2} begins ${within ? 'partway through this' : 'here'}`,
      )
    return Decoration.widget(places[block]!, mark, { side: -1, key: `${index}-${within}` })
  })
  return DecorationSet.create(doc, marks)
}
