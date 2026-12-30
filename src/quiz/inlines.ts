/** The words inside a line of a quiz, with their styles. */
import { type MarkdownNode, saysItsAddress } from './markdown'

/** A run of words, as a paper prints it. */
export interface Inline {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
}

/** Puts a paper's values into a piece of text. */
export type PutValues = (text: string) => string

const REFUSED: Record<string, string> = {
  link: 'a link',
  linkReference: 'a link',
  image: 'a picture',
  imageReference: 'a picture',
  break: 'a line break inside a paragraph',
  delete: 'struck-through text',
  html: 'HTML',
  footnoteReference: 'a footnote',
  inlineMath: 'a formula',
}

/** What Egret prints of a line of text: plain, bold and italic words, and code. Anything else is
 * refused by name, so that what a paper shows is exactly what was written. */
export function inlinesOf(
  nodes: MarkdownNode[],
  put: PutValues,
  style: Omit<Inline, 'text'> = {},
): Inline[] {
  return nodes.flatMap((node): Inline[] => {
    const inside = (more: Omit<Inline, 'text'>) =>
      inlinesOf(node.children ?? [], put, { ...style, ...more })
    if (node.type === 'text') return [{ ...style, text: put(node.value ?? '') }]
    if (node.type === 'strong') return inside({ bold: true })
    if (node.type === 'emphasis') return inside({ italic: true })
    if (node.type === 'link' && saysItsAddress(node)) return inside({})
    if (node.type !== 'inlineCode') {
      const name = REFUSED[node.type] ?? node.type
      throw new Error(`the quiz text has ${name}, which Egret cannot print`)
    }
    if (style.bold || style.italic) {
      throw new Error('the quiz text has code in bold or italic, which Egret cannot print')
    }
    return [{ code: true, text: put(node.value ?? '') }]
  })
}

export const plainText = (runs: Inline[]): string => runs.map(run => run.text).join('')
