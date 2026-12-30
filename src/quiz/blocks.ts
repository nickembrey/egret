/** A quiz as the blocks a paper is made of: headings, paragraphs, listings, questions. */
import type { QuizValues } from '../praxis/quiz-values.js'
import { blocksFromNode } from './blocks-from-node'
import type { Inline } from './inlines'
import { type MarkdownNode, readMarkdown } from './markdown'
import type { PaperQuestion } from './quiz'
import { fillPlaceholders, type MaterializedQuiz } from './values'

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

/** One paper's quiz as blocks, in order, its own headings included. */
export const paperBlocks = (quiz: MaterializedQuiz): Block[] =>
  topLevelBlocks(quiz, quiz.values).blocks.flat()

/** A quiz's text as blocks, one list for each top-level part of its Markdown, with `values` put
 * where the text names them. */
export function topLevelBlocks(
  quiz: MaterializedQuiz,
  values: QuizValues,
): { nodes: MarkdownNode[]; blocks: Block[][] } {
  const nodes = readMarkdown(quiz.body)
  const questions = new Map(quiz.questions.map(question => [question.id, question]))
  const put = (text: string) => fillPlaceholders(text, values)
  const blocks = nodes.map(node => blocksFromNode(node, put, questions))
  requireEachQuestionOnce(quiz, blocks.flat())
  return { nodes, blocks }
}

function requireEachQuestionOnce(quiz: MaterializedQuiz, blocks: Block[]): void {
  const seen = blocks.flatMap(block => (block.kind === 'question' ? [block.question.id] : []))
  const missing = quiz.questions.find(question => !seen.includes(question.id))
  if (missing || seen.length !== quiz.questions.length) {
    const id = missing?.id ?? seen[0]
    throw new Error(`question ${id} does not appear exactly once in the quiz text`)
  }
}
