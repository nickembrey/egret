/** Writes a block of the paper as Markdown, which src/quiz/blocks.ts reads as the same block. */
import type { Node } from 'prosemirror-model'
import remarkStringify from 'remark-stringify'
import { markdown, type MarkdownNode } from '../../src/quiz/markdown'
import { lineOfMarkdown, paragraphOfMarkdown } from './styled-words'
import { wordsIn } from './words'

/** Writes Markdown as src/quiz/blocks.ts reads it, so what is escaped here is just what would be
 * read otherwise there. A `value` among its pieces is Egret's own: the place of a value, written as
 * it is. */
const writer = (marks: { bullet: '-' | '*'; bulletOther: '-' | '*'; bulletOrdered: '.' | ')' }) =>
  markdown()
    .use(remarkStringify, {
      ...marks,
      listItemIndent: 'one',
      emphasis: '_',
      rule: '*',
      handlers: { value: (node: MarkdownNode) => node.value! } as never,
      // What the writer misses: a colon begins a directive before any letter or digit, as in 10:30,
      // where no other colon stands before it, and of dollar signs side by side any two can begin a
      // formula.
      unsafe: [
        { character: ':', after: '(?<!::)[^\\s!-/:-@\\[-`{-~]', inConstruct: 'phrasing' },
        { character: '$', after: '(?<=\\$\\$)|(?=\\$)', inConstruct: 'phrasing' },
      ] as never,
    })
    .freeze()

const withFirstMarks = writer({ bullet: '-', bulletOther: '*', bulletOrdered: '.' })
const withSecondMarks = writer({ bullet: '*', bulletOther: '-', bulletOrdered: ')' })

/** A block as Markdown. The second mark for lists keeps one from running into the list just above
 * it. */
export function markdownOf(node: Node, { secondListMark = false } = {}): string {
  if (node.type.name === 'refused') return node.textContent.trimEnd()
  const page = { type: 'root', children: [blockOfMarkdown(node)] }
  return (secondListMark ? withSecondMarks : withFirstMarks)
    .stringify(page as never)
    .replace(/\n+$/, '')
}

/** What a list's items are marked with. */
export const listMarkOf = (list: string): string => {
  const found = /^\s*(?:([-*+])|\d+([.)]))/.exec(list)
  return found?.[1] ?? found?.[2] ?? ''
}

function blockOfMarkdown(node: Node): MarkdownNode {
  switch (node.type.name) {
    case 'heading':
      return {
        type: 'heading',
        depth: node.attrs.depth as number,
        children: lineOfMarkdown(node),
      }
    case 'rule':
      return { type: 'thematicBreak' }
    case 'code_block':
      return {
        type: 'code',
        lang: (node.attrs.lang as string) || null,
        meta: node.attrs.meta as string | null,
        value: wordsIn(node),
      }
    case 'bullet_list':
    case 'ordered_list':
      return listOfMarkdown(node)
    case 'table':
      return tableOfMarkdown(node)
    default:
      return paragraph(node)
  }
}

const paragraph = (node: Node) => ({ type: 'paragraph', children: paragraphOfMarkdown(node) })

/** A list without the items nothing is written in. */
const listOfMarkdown = (list: Node): MarkdownNode => ({
  type: 'list',
  ordered: list.type.name === 'ordered_list',
  start: (list.attrs.start as number | undefined) ?? null,
  spread: false,
  children: list.children
    .filter(item => wordsIn(item).trim())
    .map(item => ({ type: 'listItem', spread: false, children: [paragraph(item.firstChild!)] })),
})

const tableOfMarkdown = (table: Node): MarkdownNode => ({
  type: 'table',
  align: [],
  children: table.children.map(row => ({
    type: 'tableRow',
    children: row.children.map(cell => ({
      type: 'tableCell',
      children: lineOfMarkdown(cell.firstChild!),
    })),
  })),
})
