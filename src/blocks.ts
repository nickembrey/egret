import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { saysItsAddress } from './address'
import { questionTextParts } from './praxis/question-formulas.js'
import type { QuizValues } from './praxis/quiz-values.js'
import { fill, type MaterializedQuiz, type PaperQuestion } from './quiz'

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

interface Node {
  type: string
  value?: string
  lang?: string | null
  depth?: number
  ordered?: boolean | null
  start?: number | null
  checked?: boolean | null
  url?: string
  name?: string
  attributes?: Record<string, string | null | undefined> | null
  align?: Array<string | null> | null
  children?: Node[]
}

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
type Put = (text: string) => string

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

function inlines(nodes: Node[], put: Put, style: Omit<Inline, 'text'> = {}): Inline[] {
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
        return inlines(node.children ?? [], put, { ...style, bold: true })
      case 'emphasis':
        return inlines(node.children ?? [], put, { ...style, italic: true })
      case 'link':
        if (saysItsAddress(node)) return inlines(node.children ?? [], put, style)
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
function blocksOf(node: Node, put: Put, questions: Map<string, PaperQuestion>): Block[] {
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
    const words = (inner: Node): string => inner.value ?? (inner.children ?? []).map(words).join('')
    return [
      {
        kind: 'refused',
        reason: error instanceof Error ? error.message : String(error),
        ...(node.type === 'heading' ? { heading: node.depth ?? 2, words: put(words(node)) } : {}),
      },
    ]
  }
}

function convert(node: Node, put: Put, questions: Map<string, PaperQuestion>): Block[] {
  switch (node.type) {
    case 'heading':
      return [
        { kind: 'heading', depth: node.depth ?? 2, inlines: inlines(node.children ?? [], put) },
      ]
    case 'paragraph':
      return [{ kind: 'paragraph', inlines: inlines(node.children ?? [], put) }]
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
            return inlines(shown[0]!.children ?? [], put)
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
            (row.children ?? []).map(cell => inlines(cell.children ?? [], put)),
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
function parsed(quiz: MaterializedQuiz, values: QuizValues): { nodes: Node[]; blocks: Block[][] } {
  const nodes =
    (
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkDirective)
        .use(remarkMath, { singleDollarTextMath: false })
        .parse(quiz.body) as Node
    ).children ?? []
  const questions = new Map(quiz.questions.map(question => [question.id, question]))
  const blocks = nodes.map(node => blocksOf(node, text => fill(text, values), questions))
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
  return parsed(quiz, quiz.values).blocks.flat()
}

/** What an exam can choose of a quiz: a heading with everything under it, its subheadings included,
 * up to the next heading that is not a smaller one; in a quiz without headings, a question with the
 * text since the question before. `within` is the place of the heading this one stands under, if it
 * stands under one. */
export interface Choice {
  title: string
  depth: number
  blocks: Block[]
  questions: number
  within: number | null
}

const plain = (runs: Inline[]) => runs.map(run => run.text).join('')
/** A block that is a heading, one that cannot be printed included: its size and its words. */
const headed = (block: Block | undefined): { depth: number; title: string } | null =>
  block?.kind === 'heading'
    ? { depth: block.depth, title: plain(block.inlines) }
    : block?.kind === 'refused' && block.heading !== undefined
      ? { depth: block.heading, title: block.words ?? '' }
      : null

/** A quiz as an exam takes it: its opening text, which every exam that draws on the quiz carries,
 * and what can be chosen of it, in the quiz's order. The quiz is taken as Praxis shows it: one
 * text, a randomized quiz's introduction first and then the quiz's own.
 *
 * The title is set aside first, by the rule Praxis shows a lesson with (its `remarkLessonTitle`):
 * the top-level heading that text opens with, when its words are the quiz's title, runs of spaces
 * aside, and it holds nothing but plain, bold, italic or struck words and code. An exam has a title
 * of its own, so that heading is on no exam and cannot be chosen. Every other heading is a heading
 * of the quiz and can be, one in the introduction too. What stands before the first heading or
 * question is the opening text. In a quiz with headings, a question that stands before the first of
 * them is under none, and no exam takes it or the text after it; `loose` counts such questions.
 * `values` are put into the text: by default the paper's own. */
export function examParts(
  quiz: MaterializedQuiz,
  values: QuizValues = quiz.values,
): { opening: Block[]; choices: Choice[]; loose: number } {
  const { nodes, blocks } = parsed(quiz, values)
  const first = nodes[0]
  const words = (node: Node): string | null => {
    if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? ''
    if (!['heading', 'emphasis', 'strong', 'delete'].includes(node.type)) return null
    const parts = (node.children ?? []).map(words)
    return parts.includes(null) ? null : parts.join('')
  }
  const same = (text: string) => text.replace(/\s+/g, ' ').trim()
  const title = first?.type === 'heading' && first.depth === 1 ? words(first) : null
  const body = (
    title !== null && same(title) === same(quiz.title) ? blocks.slice(1) : blocks
  ).flat()
  const start = body.findIndex(block => headed(block) || block.kind === 'question')
  const opening = start < 0 ? body : body.slice(0, start)
  const rest = start < 0 ? [] : body.slice(start)
  const choices: Choice[] = []
  if (rest.some(headed)) {
    // The headings the next one may stand under, nearest last, as places among the choices.
    const above: number[] = []
    rest.forEach((block, index) => {
      const heading = headed(block)
      if (!heading) return
      let end = index + 1
      while (end < rest.length && !((headed(rest[end])?.depth ?? Infinity) <= heading.depth)) end++
      while (above.length && choices[above.at(-1)!]!.depth >= heading.depth) above.pop()
      const under = rest.slice(index, end)
      choices.push({
        title: heading.title,
        depth: heading.depth,
        blocks: under,
        within: above.at(-1) ?? null,
        questions: under.filter(inner => inner.kind === 'question').length,
      })
      above.push(choices.length - 1)
    })
  } else {
    let from = 0
    rest.forEach((block, index) => {
      if (block.kind !== 'question') return
      choices.push({
        title: plain(block.prompt),
        depth: 0,
        blocks: rest.slice(from, index + 1),
        questions: 1,
        within: null,
      })
      from = index + 1
    })
    // Text after the last question goes with it.
    choices.at(-1)?.blocks.push(...rest.slice(from))
  }
  const loose =
    rest.filter(block => block.kind === 'question').length -
    choices
      .filter(choice => choice.within === null)
      .reduce((sum, choice) => sum + choice.questions, 0)
  return { opening, choices, loose }
}
