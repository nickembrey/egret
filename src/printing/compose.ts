/** What stands on one paper of a printing. */
import type { PaperBlock, PaperContent } from '../paper/content'
import { type Block, paperBlocks } from '../quiz/blocks'
import { type Choice, examParts } from '../quiz/exam-choices'
import { plainText } from '../quiz/inlines'
import type { PaperQuestion, QuizSource } from '../quiz/quiz'
import { materialize, type MaterializedQuiz } from '../quiz/values'
import { paperLabel, type Printing, type PrintingPaper, type PrintingPart } from './record'

/** One paper as printed: its content, each question with this paper's own answer, and each prompt
 * and each choice as this paper words it. */
export interface ComposedPaper {
  content: PaperContent
  questions: Map<string, PaperQuestion>
  prompts: Map<string, string>
  options: Map<string, string[]>
}

/** Refuses parts that make no printing: a printing is one whole quiz, or an exam of chosen headings
 * from one or more quizzes, each named once. */
export function checkParts(parts: PrintingPart[]): void {
  if (!parts.length) throw new Error('choose a quiz to print')
  if (new Set(parts.map(part => part.quiz)).size !== parts.length) {
    throw new Error('an exam names each quiz once')
  }
  if (parts.length > 1 && parts.some(part => part.chosen === undefined)) {
    throw new Error('an exam of more than one quiz is made of chosen headings of each')
  }
}

/** Builds one paper with its own values: the whole quiz, or an exam's parts one after another. */
export function composePaper(
  printing: Pick<Printing, 'code' | 'title' | 'parts'>,
  sources: QuizSource[],
  paper: Pick<PrintingPaper, 'number' | 'values'>,
): ComposedPaper {
  checkParts(printing.parts)
  if (sources.length !== printing.parts.length) {
    throw new Error('a printing has one quiz for each of its parts')
  }
  // Two quizzes may give questions the same id, so an exam of more than one names the quiz too.
  const keyOf = (quiz: string, id: string) => (sources.length > 1 ? `${quiz}/${id}` : id)
  const blocks = printing.parts.flatMap((part, index) => {
    const source = sources[index]!
    return blocksOfPart(part, materialize(source, paper.values[index]!)).map((block): PaperBlock =>
      block.kind === 'question' ? { ...block, key: keyOf(source.slug, block.question.id) } : block,
    )
  })
  const asked = blocks.filter(block => block.kind === 'question')
  if (!asked.length) throw new Error('the chosen headings hold no question between them')
  return {
    questions: new Map(asked.map(({ key, question }) => [key, question])),
    prompts: new Map(asked.map(({ key, prompt }) => [key, plainText(prompt)])),
    options: new Map(asked.map(({ key, options }) => [key, options.map(plainText)])),
    content: {
      label: paperLabel(printing.code, paper.number),
      code: `PL1:${printing.code}:${paper.number}`,
      title: printing.title,
      blocks,
    },
  }
}

/** A whole quiz, or its opening text and then its chosen headings. */
function blocksOfPart(part: PrintingPart, quiz: MaterializedQuiz): Block[] {
  if (part.chosen === undefined) return paperBlocks(quiz)
  const { opening, choices } = examParts(quiz)
  const chosen = chosenIn(part.quiz, part.chosen, choices)
  return [...opening, ...chosen.flatMap(choice => choice.blocks)]
}

/** The chosen headings of a quiz, in the quiz's order. A chosen heading comes whole, so one that
 * stands under another chosen heading is already on the paper, and naming it too is refused. */
function chosenIn(quiz: string, places: number[], choices: Choice[]): Choice[] {
  if (!places.length) throw new Error(`${quiz}: choose at least one heading`)
  for (const place of places) {
    if (!Number.isInteger(place) || place < 1 || place > choices.length) {
      throw new Error(`${quiz} has no heading ${place}: it has ${choices.length} to choose from`)
    }
    if (places.indexOf(place) !== places.lastIndexOf(place)) {
      throw new Error(`${quiz}: heading ${place} is chosen twice`)
    }
    const above = headingsAbove(place, choices).find(other => places.includes(other))
    if (above !== undefined) {
      throw new Error(
        `${quiz}: heading ${place} stands under heading ${above}, which is chosen and comes whole`,
      )
    }
  }
  return [...places].sort((one, other) => one - other).map(place => choices[place - 1]!)
}

/** The places of the headings one stands under, nearest first. */
function headingsAbove(place: number, choices: Choice[]): number[] {
  const { within } = choices[place - 1]!
  return within === null ? [] : [within + 1, ...headingsAbove(within + 1, choices)]
}
