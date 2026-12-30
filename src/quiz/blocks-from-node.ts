/** Makes blocks of a part of a quiz's Markdown, with one function for each kind of part. */
import { questionTextParts } from '../praxis/question-formulas.js'
import { messageOf } from '../shared/errors'
import type { Block } from './blocks'
import { type Inline, inlinesOf, type PutValues } from './inlines'
import { type MarkdownNode, wordsOf } from './markdown'
import type { PaperQuestion } from './quiz'

/** A true-false question's two tick boxes, in the order they are printed and read. */
export const TRUE_FALSE = ['True', 'False']

const QUESTIONS = new Set(['numeric', 'multiple-choice', 'true-false'])

/** Text that cannot be printed becomes a refused block, so it stops only a paper it would be on. A
 * question that the quiz's text and its grading disagree on is refused for every paper. */
export function blocksFromNode(
  node: MarkdownNode,
  put: PutValues,
  questions: Map<string, PaperQuestion>,
): Block[] {
  if (isDirective(node) && QUESTIONS.has(node.name ?? '')) {
    return [questionBlock(node, put, questions)]
  }
  try {
    return textBlocks(node, put)
  } catch (error) {
    const heading =
      node.type === 'heading' ? { heading: node.depth ?? 2, words: put(wordsOf(node)) } : {}
    return [{ kind: 'refused', reason: messageOf(error), ...heading }]
  }
}

const isDirective = (node: MarkdownNode) =>
  node.type === 'containerDirective' || node.type === 'leafDirective'

const cannotPrint = (what: string) =>
  new Error(`the quiz text has ${what}, which Egret cannot print`)

function textBlocks(node: MarkdownNode, put: PutValues): Block[] {
  if (isDirective(node)) throw new Error(`the quiz uses :::${node.name}, which cannot be printed`)
  if (HIDDEN.has(node.type)) return []
  const inlines = () => inlinesOf(node.children ?? [], put)
  switch (node.type) {
    case 'heading':
      return [{ kind: 'heading', depth: node.depth ?? 2, inlines: inlines() }]
    case 'paragraph':
      return [{ kind: 'paragraph', inlines: inlines() }]
    case 'code':
      return [codeBlock(node, put)]
    case 'thematicBreak':
      return [{ kind: 'rule' }]
    case 'list':
      return [listBlock(node, put)]
    case 'table':
      return [tableBlock(node, put)]
    case 'math':
      throw cannotPrint('a formula')
    default:
      throw new Error(`the quiz text uses ${node.type}, which Egret cannot print`)
  }
}

/** Parts of Markdown that show nothing on a page by themselves. A link that uses a definition is
 * refused where it stands. */
const HIDDEN = new Set(['definition', 'footnoteDefinition'])

function codeBlock(node: MarkdownNode, put: PutValues): Block {
  // A diagram is drawn from its source on a Praxis page, which Egret cannot do.
  return node.lang === 'mermaid'
    ? { kind: 'refused', reason: 'the quiz text has a Mermaid diagram, which Egret cannot draw' }
    : { kind: 'code', text: put(node.value ?? '') }
}

const listBlock = (node: MarkdownNode, put: PutValues): Block => ({
  kind: 'list',
  ordered: node.ordered === true,
  start: node.start ?? 1,
  items: (node.children ?? []).map(item => listItem(item, put)),
})

const IN_LIST_ITEM: Record<string, string> = {
  code: 'a code listing',
  list: 'a list inside it',
  blockquote: 'a quotation',
  table: 'a table',
  heading: 'a heading',
  html: 'HTML',
  math: 'a formula',
}

/** A list item prints as one paragraph; anything else in it is named. */
function listItem(item: MarkdownNode, put: PutValues): Inline[] {
  if (typeof item.checked === 'boolean') throw cannotPrint('a list of tick boxes')
  const shown = (item.children ?? []).filter(child => !HIDDEN.has(child.type))
  if (!shown.length) throw cannotPrint('an empty list item')
  const other = shown.find(child => child.type !== 'paragraph')
  if (other) throw cannotPrint(`a list item holding ${IN_LIST_ITEM[other.type] ?? other.type}`)
  if (shown.length > 1) throw cannotPrint('a list item of more than one paragraph')
  return inlinesOf(shown[0]!.children ?? [], put)
}

/** A table prints as plain cells: no aligned columns, and every row as wide as the header. */
function tableBlock(node: MarkdownNode, put: PutValues): Block {
  if (node.align?.some(side => side)) throw cannotPrint('a table with aligned columns')
  const rows = (node.children ?? []).map(row => row.children ?? [])
  if (rows.some(cells => cells.length !== rows[0]!.length)) {
    throw cannotPrint('a table whose rows are not all as wide as its header')
  }
  return {
    kind: 'table',
    rows: rows.map(cells => cells.map(cell => inlinesOf(cell.children ?? [], put))),
  }
}

function questionBlock(
  node: MarkdownNode,
  put: PutValues,
  questions: Map<string, PaperQuestion>,
): Block {
  const id = node.attributes?.id
  const question = questions.get(id ?? '')
  if (!question) {
    throw new Error(`the quiz text has a question the grading definition lacks: ${id}`)
  }
  const options = choicesOf(question)
  // Formulas are found before values are put in, as Praxis finds them: a value such as $10 would
  // hide one.
  const formula = [question.prompt, ...options].some(text =>
    questionTextParts(text).some(part => part.kind === 'formula'),
  )
  return {
    kind: 'question',
    question,
    formula,
    prompt: [{ text: put(question.prompt) }],
    options: options.map(option => [{ text: put(option) }]),
  }
}

function choicesOf(question: PaperQuestion): string[] {
  if (question.kind === 'multiple-choice') return question.options
  return question.kind === 'true-false' ? TRUE_FALSE : []
}
