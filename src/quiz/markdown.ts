/** How a quiz's Markdown is read. The program and the page's designer both read it here, so that
 * what is written on the page is what is printed. */
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

/** A piece of Markdown, as its reader gives it: a paragraph, a word in bold, a question. */
export interface MarkdownNode {
  type: string
  value?: string
  children?: MarkdownNode[]
  position?: {
    start: { line: number; offset?: number }
    end: { line: number; offset?: number }
  }
  /** Of a heading, its size; of a list, how it is numbered, and whether its items stand apart. */
  depth?: number
  ordered?: boolean | null
  start?: number | null
  spread?: boolean
  /** Of a list's item, whether it is ticked, when it has a box to tick. */
  checked?: boolean | null
  /** Of a code listing, its language, and what is written after it. */
  lang?: string | null
  meta?: string | null
  /** Of a table, the side each column is set to. */
  align?: Array<string | null> | null
  /** Of a link, where it leads. */
  url?: string
  /** Of a directive such as `:::numeric{id="a"}`, its name and what stands in the braces. */
  name?: string
  attributes?: Record<string, string | null | undefined> | null
}

const withoutFormulas = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).freeze()

/** The reader of a quiz as it is printed, where `$$` begins a formula. A table is written, when it
 * is, without spaces to line its columns up. */
export const markdown = unified()
  .use(remarkParse)
  .use(remarkGfm, { tablePipeAlign: false })
  .use(remarkDirective)
  .use(remarkMath, { singleDollarTextMath: false })
  .freeze()

const topLevel = (root: unknown) => (root as MarkdownNode).children ?? []

export const readMarkdown = (text: string): MarkdownNode[] => topLevel(markdown.parse(text))

/** Reads Markdown with a formula as the text it is written in, so that its lines stay as they are.
 */
export const readMarkdownLeavingFormulas = (text: string): MarkdownNode[] =>
  topLevel(withoutFormulas.parse(text))

/** Whether a link says its own address and nothing else, as one that Markdown makes of an address
 * in the text does. On paper it is those words. A link with words of its own hides an address that
 * a paper cannot show. */
export function saysItsAddress(link: MarkdownNode): boolean {
  const words = wordsOf(link)
  return ['', 'http://', 'mailto:'].some(before => link.url === before + words)
}

/** All the words in a piece of Markdown, without how they are set. */
export const wordsOf = (node: MarkdownNode): string =>
  node.value ?? (node.children ?? []).map(wordsOf).join('')
