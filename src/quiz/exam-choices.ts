/** What an exam can take from a quiz: its headings, each with everything under it. */
import type { QuizValues } from '../praxis/quiz-values.js'
import { type Block, type Inline, topLevelBlocks } from './blocks'
import type { MarkdownNode } from './markdown'
import type { MaterializedQuiz } from './values'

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

const plainWords = (runs: Inline[]) => runs.map(run => run.text).join('')

/** A block that is a heading, one that cannot be printed included: its size and its words. */
const headingOf = (block: Block | undefined): { depth: number; title: string } | null =>
  block?.kind === 'heading'
    ? { depth: block.depth, title: plainWords(block.inlines) }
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
  const { nodes, blocks } = topLevelBlocks(quiz, values)
  const first = nodes[0]
  const words = (node: MarkdownNode): string | null => {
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
  const start = body.findIndex(block => headingOf(block) || block.kind === 'question')
  const opening = start < 0 ? body : body.slice(0, start)
  const rest = start < 0 ? [] : body.slice(start)
  const choices: Choice[] = []
  if (rest.some(headingOf)) {
    // The headings the next one may stand under, nearest last, as places among the choices.
    const above: number[] = []
    rest.forEach((block, index) => {
      const heading = headingOf(block)
      if (!heading) return
      let end = index + 1
      while (end < rest.length && !((headingOf(rest[end])?.depth ?? Infinity) <= heading.depth)) {
        end++
      }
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
        title: plainWords(block.prompt),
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
