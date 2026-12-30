/** What an exam can take from a quiz: its headings, each with everything under it. */
import type { QuizValues } from '../praxis/quiz-values.js'
import { type Block, topLevelBlocks } from './blocks'
import { plainText } from './inlines'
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

/** A quiz as an exam takes it: its opening text, which every exam that draws on the quiz carries,
 * and what can be chosen of it, in the quiz's order. The quiz is taken as Praxis shows it: one
 * text, a randomized quiz's introduction first and then the quiz's own.
 *
 * An exam has a title of its own, so the quiz's title is on no exam and cannot be chosen. Every
 * other heading is a heading of the quiz and can be, one in the introduction too. What stands
 * before the first heading or question is the opening text. In a quiz with headings, a question
 * that stands before the first of them is under none, and no exam takes it or the text after it;
 * `loose` counts such questions. `values` are put into the text: by default the paper's own. */
export function examParts(
  quiz: MaterializedQuiz,
  values: QuizValues = quiz.values,
): { opening: Block[]; choices: Choice[]; loose: number } {
  const { nodes, blocks } = topLevelBlocks(quiz, values)
  const body = (startsWithTitle(nodes, quiz.title) ? blocks.slice(1) : blocks).flat()
  const first = body.findIndex(block => headingOf(block) || block.kind === 'question')
  if (first < 0) return { opening: body, choices: [], loose: 0 }

  const rest = body.slice(first)
  const choices = rest.some(headingOf) ? choicesByHeading(rest) : choicesByQuestion(rest)
  const inChoices = choices
    .filter(choice => choice.within === null)
    .reduce((sum, choice) => sum + choice.questions, 0)
  return { opening: body.slice(0, first), choices, loose: countQuestions(rest) - inChoices }
}

/** Whether a text opens with its quiz's title, by the rule Praxis shows a lesson with (its
 * `remarkLessonTitle`): a top-level heading whose words are the title, runs of spaces aside, and
 * which holds nothing but plain, bold, italic or struck words and code. */
function startsWithTitle([first]: MarkdownNode[], title: string): boolean {
  if (first?.type !== 'heading' || first.depth !== 1) return false
  const words = titleWords(first)
  const same = (text: string) => text.replace(/\s+/g, ' ').trim()
  return words !== null && same(words) === same(title)
}

function titleWords(node: MarkdownNode): string | null {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? ''
  if (!['heading', 'emphasis', 'strong', 'delete'].includes(node.type)) return null
  const parts = (node.children ?? []).map(titleWords)
  return parts.includes(null) ? null : parts.join('')
}

/** The size and the words of a block that is a heading, one that cannot be printed included. */
function headingOf(block: Block): { depth: number; title: string } | null {
  if (block.kind === 'heading') return { depth: block.depth, title: plainText(block.inlines) }
  if (block.kind !== 'refused' || block.heading === undefined) return null
  return { depth: block.heading, title: block.words ?? '' }
}

const countQuestions = (blocks: Block[]) => blocks.filter(block => block.kind === 'question').length

function choicesByHeading(blocks: Block[]): Choice[] {
  const choices: Choice[] = []
  // The headings the next one may stand under, nearest last, as places among the choices.
  const above: number[] = []
  for (const [index, block] of blocks.entries()) {
    const heading = headingOf(block)
    if (!heading) continue
    while (above.length && choices[above.at(-1)!]!.depth >= heading.depth) above.pop()
    const next = blocks.findIndex(
      (other, place) => place > index && (headingOf(other)?.depth ?? Infinity) <= heading.depth,
    )
    const under = blocks.slice(index, next < 0 ? undefined : next)
    choices.push({
      ...heading,
      blocks: under,
      questions: countQuestions(under),
      within: above.at(-1) ?? null,
    })
    above.push(choices.length - 1)
  }
  return choices
}

function choicesByQuestion(blocks: Block[]): Choice[] {
  const choices: Choice[] = []
  let from = 0
  for (const [index, block] of blocks.entries()) {
    if (block.kind !== 'question') continue
    choices.push({
      title: plainText(block.prompt),
      depth: 0,
      blocks: blocks.slice(from, index + 1),
      questions: 1,
      within: null,
    })
    from = index + 1
  }
  // Text after the last question goes with it.
  choices.at(-1)?.blocks.push(...blocks.slice(from))
  return choices
}
