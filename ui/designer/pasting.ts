/** Fits what is pasted to where it goes. A question's words and a cell are one line; lines pasted
 * into a choice are a choice each. */
import { Fragment, Slice, type Node } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import { isInTable } from 'prosemirror-tables'
import { textWithValues } from './paper-from-form'
import { isQuestion, schema } from './schema'
import { valueNames } from './selection'

const { nodes } = schema

/** Copied pages break their lines wherever they like; only a marked break is one. */
export const linesOfPastedHtml = (html: string): string =>
  /<pre[\s>]/i.test(html)
    ? html
    : html.replace(/\s*[\r\n]+\s*/g, ' ').replace(/<br\b[^>]*>/gi, '\n')

export function fitPasted(pasted: Slice, state: EditorState): Slice {
  const names = valueNames(state)
  const place = state.selection.$from.parent.type
  const lines = linesOf(pasted.content)
  if (!takesOneLine(state) || lines.length < 2 || holdsQuestion(pasted.content)) {
    return new Slice(withValues(pasted.content, names), pasted.openStart, pasted.openEnd)
  }
  if (place === nodes.option) {
    const options = lines
      .filter(line => line.length)
      .map(line => nodes.option.create(null, withoutMarks(line)))
    return new Slice(withValues(Fragment.fromArray(options), names), 1, 1)
  }
  const inOneLine = lines.flatMap((line, index) => [
    ...(index && line.length ? [schema.text(' ')] : []),
    ...(place === nodes.paragraph ? line : withoutMarks(line)),
  ])
  return new Slice(withValues(Fragment.fromArray(inOneLine), names), 0, 0)
}

/** Whether what holds the cursor is of one line: a question's words, a choice or a cell. */
function takesOneLine(state: EditorState): boolean {
  const { type } = state.selection.$from.parent
  return (
    type === nodes.prompt || type === nodes.option || (type === nodes.paragraph && isInTable(state))
  )
}

/** What each paragraph, heading, listing or other line of words holds. */
function linesOf(content: Fragment): Node[][] {
  const lines: Node[][] = []
  content.descendants(node => {
    if (node.isTextblock) lines.push([...node.children])
    return !node.isTextblock
  })
  return lines
}

function holdsQuestion(content: Fragment): boolean {
  let holds = false
  content.descendants(node => {
    holds ||= isQuestion(node.type.name)
  })
  return holds
}

const withoutMarks = (line: Node[]) => line.map(node => node.mark([]))

/** The same, with each value that its text names in its place. */
function withValues(content: Fragment, names: ReadonlySet<string>): Fragment {
  return Fragment.fromArray(
    content.content.flatMap(node => {
      if (node.isText) return textWithValues(node.text!, names, node.marks)
      return node.isLeaf ? node : node.copy(withValues(node.content, names))
    }),
  )
}
