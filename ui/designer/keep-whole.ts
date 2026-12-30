/** Keeps a paper whole however it is changed: every question has an id of its own and at most one
 * right choice, and an empty line ends the paper, so there is always a place to go on writing. */
import type { Node } from 'prosemirror-model'
import { Plugin, type Transaction } from 'prosemirror-state'
import { unusedId } from './blocks'
import { isQuestion, schema } from './schema'

const { nodes } = schema

export const keepWhole = new Plugin({
  appendTransaction(changes, _before, { doc, tr }) {
    if (!changes.some(change => change.docChanged)) return null
    giveIds(doc, tr)
    keepOneRightChoice(doc, tr)
    endWithLine(doc, tr)
    return tr.docChanged ? tr : null
  },
})

function giveIds(doc: Node, tr: Transaction): void {
  const seen = new Set<string>()
  doc.forEach((node, pos) => {
    if (!isQuestion(node.type.name)) return
    let id = node.attrs.id as string
    if (!id || seen.has(id)) {
      id = unusedId(tr.doc)
      tr.setNodeAttribute(pos, 'id', id).setNodeAttribute(pos, 'kept', null)
    }
    seen.add(id)
  })
}

/** Of several right choices the first stays right. */
function keepOneRightChoice(doc: Node, tr: Transaction): void {
  doc.forEach((node, pos) => {
    let hasRight = false
    node.forEach((option, offset) => {
      if (!option.attrs.right) return
      if (hasRight) tr.setNodeAttribute(pos + 1 + offset, 'right', false)
      hasRight = true
    })
  })
}

function endWithLine(doc: Node, tr: Transaction): void {
  if (!endsWithLine(doc)) tr.insert(tr.doc.content.size, nodes.paragraph.create())
}

export const endsWithLine = ({ lastChild }: Node): boolean =>
  lastChild!.type === nodes.paragraph && !lastChild!.childCount
