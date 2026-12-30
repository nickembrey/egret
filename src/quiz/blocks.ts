/** A quiz as the blocks a paper is made of: headings, paragraphs, listings, questions. */
import { questionTextParts } from '../praxis/question-formulas.js'
import type { QuizValues } from '../praxis/quiz-values.js'
import { messageOf } from '../shared/errors'
import { type MarkdownNode, readMarkdown, saysItsAddress, wordsOf } from './markdown'
import type { PaperQuestion } from './quiz'
import { fillPlaceholders, type MaterializedQuiz } from './values'

export interface Inline {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
}

export type Block =
  | { kind: 'heading'; depth: number; inlines: Inline[] }
  | { kind: 'paragraph'; inlines: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { kind: 'rule' }
  | { kind: 'table'; rows: Inline[][][] }
  /** `formula`: the question, as written, has a formula in its prompt or a choice. */
  | {
      kind: 'question'
      question: PaperQuestion
      formula: boolean
      prompt: Inline[]
      options: Inline[][]
    }
  /** Text Egret cannot print as written. A paper it would be on is refused with the reason. A
   * heading that cannot be printed is a heading still, with what stands under it: `heading` is its
   * size, and `words` its plain words. */
  | { kind: 'refused'; reason: string; heading?: number; words?: string }

/** Parts of Markdown that show nothing on a page by themselves. */
const HIDDEN = new Set(['definition', 'footnoteDefinition'])

const BLOCK_NAMES: Record<string, string> = {
  code: 'a code listing',
  list: 'a list inside it',
  blockquote: 'a quotation',
  table: 'a table',
  heading: 'a heading',
  html: 'HTML',
  math: 'a formula',
}

/** A true-false question's two tick boxes, in the order they are printed and read. */
export const TRUE_FALSE = ['True', 'False']

const QUESTION_DIRECTIVES = new Set(['numeric', 'multiple-choice', 'true-false'])

/** Puts a paper's values into a piece of text. */
type PutValues = (text: string) => string

/** What Egret prints of a line of text: plain, bold and italic words, and code. Anything else is
 * refused by name, so that what a paper shows is exactly what was written. */
const INLINE_NAMES: Record<string, string> = {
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

function inlinesOf(
  nodes: MarkdownNode[],
  put: PutValues,
  style: Omit<Inline, 'text'> = {},
): Inline[] {
  return nodes.flatMap((node): Inline[] => {
    switch (node.type) {
      case 'text':
        return [{ ...style, text: put(node.value ?? '') }]
      case 'inlineCode':
        if (style.bold || style.italic) {
          throw new Error('the quiz text has code in bold or italic, which Egret cannot print')
        }
        return [{ code: true, text: put(node.value ?? '') }]
      case 'strong':
        return inlinesOf(node.children ?? [], put, { ...style, bold: true })
      case 'emphasis':
        return inlinesOf(node.children ?? [], put, { ...style, italic: true })
      case 'link':
        if (saysItsAddress(node)) return inlinesOf(node.children ?? [], put, style)
      // Any other link is refused like the rest.
      default:
        throw new Error(
          `the quiz text has ${INLINE_NAMES[node.type] ?? node.type}, which Egret cannot print`,
        )
    }
  })
}

/** A part of the quiz text as blocks. Text that cannot be printed becomes a refused block, so it
 * stops only a paper it would be on. */
function blocksOf(
  node: MarkdownNode,
  put: PutValues,
  questions: Map<string, PaperQuestion>,
): Block[] {
  // A question the quiz's text and its grading disagree on is refused for every paper; anything
  // else only where it would be printed.
  if (
    (node.type === 'containerDirective' || node.type === 'leafDirective') &&
    QUESTION_DIRECTIVES.has(node.name ?? '')
  ) {
    return convert(node, put, questions)
  }
  try {
    return convert(node, put, questions)
  } catch (error) {
    return [
      {
        kind: 'refused',
        reason: messageOf(error),
        ...(node.type === 'heading' ? { heading: node.depth ?? 2, words: put(wordsOf(node)) } : {}),
      },
    ]
  }
}

function convert(
  node: MarkdownNode,
  put: PutValues,
  questions: Map<string, PaperQuestion>,
): Block[] {
  switch (node.type) {
    case 'heading':
      return [
        { kind: 'heading', depth: node.depth ?? 2, inlines: inlinesOf(node.children ?? [], put) },
      ]
    case 'paragraph':
      return [{ kind: 'paragraph', inlines: inlinesOf(node.children ?? [], put) }]
    // A diagram is drawn from its source on a Praxis page, which Egret cannot do.
    case 'code':
      return node.lang === 'mermaid'
        ? [
            {
              kind: 'refused',
              reason: 'the quiz text has a Mermaid diagram, which Egret cannot draw',
            },
          ]
        : [{ kind: 'code', text: put(node.value ?? '') }]
    case 'thematicBreak':
      return [{ kind: 'rule' }]
    case 'math':
      throw new Error('the quiz text has a formula, which Egret cannot print')
    // A definition shows nothing on a page; a link that uses it is refused where it stands.
    case 'definition':
    case 'footnoteDefinition':
      return []
    case 'list':
      return [
        {
          kind: 'list',
          ordered: node.ordered === true,
          start: node.start ?? 1,
          items: (node.children ?? []).map(item => {
            if (typeof item.checked === 'boolean') {
              throw new Error('the quiz text has a list of tick boxes, which Egret cannot print')
            }
            // A list item prints as one paragraph; anything else in it is named.
            const shown = (item.children ?? []).filter(child => !HIDDEN.has(child.type))
            if (!shown.length) {
              throw new Error('the quiz text has an empty list item, which Egret cannot print')
            }
            const other = shown.find(child => child.type !== 'paragraph')
            if (other) {
              throw new Error(
                `the quiz text has a list item holding ${BLOCK_NAMES[other.type] ?? other.type}, which Egret cannot print`,
              )
            }
            if (shown.length > 1) {
              throw new Error(
                'the quiz text has a list item of more than one paragraph, which Egret cannot print',
              )
            }
            return inlinesOf(shown[0]!.children ?? [], put)
          }),
        },
      ]
    case 'table': {
      // A table prints as plain cells: no aligned columns, and every row as wide as the header.
      if (node.align?.some(side => side)) {
        throw new Error('the quiz text has a table with aligned columns, which Egret cannot print')
      }
      const rows = node.children ?? []
      const width = rows[0]?.children?.length ?? 0
      if (rows.some(row => (row.children?.length ?? 0) !== width)) {
        throw new Error(
          'the quiz text has a table whose rows are not all as wide as its header, which Egret cannot print',
        )
      }
      return [
        {
          kind: 'table',
          rows: rows.map(row =>
            (row.children ?? []).map(cell => inlinesOf(cell.children ?? [], put)),
          ),
        },
      ]
    }
    case 'containerDirective':
    case 'leafDirective': {
      if (!QUESTION_DIRECTIVES.has(node.name ?? '')) {
        throw new Error(`the quiz uses :::${node.name}, which cannot be printed`)
      }
      const question = questions.get(node.attributes?.id ?? '')
      if (!question) {
        throw new Error(
          `the quiz text has a question the grading definition lacks: ${node.attributes?.id}`,
        )
      }
      const options =
        question.kind === 'multiple-choice'
          ? question.options
          : question.kind === 'true-false'
            ? TRUE_FALSE
            : []
      // Formulas are found before values are put in, as Praxis finds them: a value such as $10
      // would hide one.
      const formula = [question.prompt, ...options].some(text =>
        questionTextParts(text).some(part => part.kind === 'formula'),
      )
      return [
        {
          kind: 'question',
          question,
          formula,
          prompt: [{ text: put(question.prompt) }],
          options: options.map(option => [{ text: put(option) }]),
        },
      ]
    }
    default:
      throw new Error(`the quiz text uses ${node.type}, which Egret cannot print`)
  }
}

/** A quiz's text as blocks, one list for each top-level part of its Markdown, with `values` put
 * where the text names them. */
export function topLevelBlocks(
  quiz: MaterializedQuiz,
  values: QuizValues,
): { nodes: MarkdownNode[]; blocks: Block[][] } {
  const nodes = readMarkdown(quiz.body)
  const questions = new Map(quiz.questions.map(question => [question.id, question]))
  const blocks = nodes.map(node =>
    blocksOf(node, text => fillPlaceholders(text, values), questions),
  )
  const seen = blocks
    .flat()
    .flatMap(block => (block.kind === 'question' ? [block.question.id] : []))
  const missing = quiz.questions.find(question => !seen.includes(question.id))
  if (missing || seen.length !== quiz.questions.length) {
    throw new Error(
      `question ${missing?.id ?? seen[0]} does not appear exactly once in the quiz text`,
    )
  }
  return { nodes, blocks }
}

/** One paper's quiz as blocks, in order, its own headings included. */
export function paperBlocks(quiz: MaterializedQuiz): Block[] {
  return topLevelBlocks(quiz, quiz.values).blocks.flat()
}
