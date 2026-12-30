/** Takes a quiz's text apart into its questions and what stands between them, each as written. */
import { type MarkdownNode, readMarkdownLeavingFormulas } from '../markdown'
import type { FormPart } from './form'

type LessonPart = FormPart | { kind: 'question'; node: MarkdownNode }

export function* lessonParts(lesson: string): Generator<LessonPart> {
  let words: MarkdownNode[] = []
  for (const node of readMarkdownLeavingFormulas(lesson)) {
    const part = isQuestion(node) ? { kind: 'question' as const, node } : codePart(node, lesson)
    if (!part) {
      words.push(node)
      continue
    }
    yield* textPart(words, lesson)
    words = []
    yield part
  }
  yield* textPart(words, lesson)
}

/** The lines a part of a text stands on. */
export const linesOf = (node: MarkdownNode, text: string): string => linesBetween(node, node, text)

const linesBetween = (first: MarkdownNode, last: MarkdownNode, text: string): string =>
  text
    .split('\n')
    .slice(first.position!.start.line - 1, last.position!.end.line)
    .join('\n')

const isQuestion = (node: MarkdownNode) =>
  node.type === 'containerDirective' || node.type === 'leafDirective'

/** Code the form has a box for: written between ``` lines, and no diagram. Any other is edited in
 * the text around it. */
function codePart(node: MarkdownNode, lesson: string): FormPart | null {
  if (node.type !== 'code' || node.lang === 'mermaid' || node.meta) return null
  if (!linesOf(node, lesson).startsWith('```')) return null
  return { kind: 'code', text: node.value ?? '', ...(node.lang ? { lang: node.lang } : {}) }
}

function* textPart(nodes: MarkdownNode[], lesson: string): Generator<FormPart> {
  if (!nodes.length) return
  const text = linesBetween(nodes[0]!, nodes.at(-1)!, lesson)
  // A question whose first line is not written right is no question to Markdown, only words with
  // colons before them.
  if (/^[ \t]*:{2,}/m.test(text)) {
    throw new Error('a question in it is not written as Egret reads one')
  }
  yield { kind: 'text', text }
}
