/** What stands on one paper of a printing. */
import type { PaperContent } from '../paper/render'
import { type Block, paperBlocks } from '../quiz/blocks'
import { type Choice, examParts } from '../quiz/exam-choices'
import type { PaperQuestion, QuizSource } from '../quiz/quiz'
import { materialize } from '../quiz/values'
import { paperLabel, type Printing, type PrintingPaper, type PrintingPart } from './record'

/** One paper as printed: its content, each question with this paper's own answer, and each prompt
 * and each choice as this paper words it. */
export interface ComposedPaper {
  content: PaperContent
  questions: Map<string, PaperQuestion>
  prompts: Map<string, string>
  options: Map<string, string[]>
}

/** The headings a part chooses, in the quiz's order. A chosen heading comes whole, so one that
 * stands under another chosen heading is already on the paper, and naming it too is refused. */
function chosenParts(part: PrintingPart, choices: Choice[]): Choice[] {
  const chosen = part.chosen ?? []
  if (!chosen.length) throw new Error(`${part.quiz}: choose at least one heading`)
  for (const place of chosen) {
    if (!Number.isInteger(place) || place < 1 || place > choices.length) {
      throw new Error(
        `${part.quiz} has no heading ${place}: it has ${choices.length} to choose from`,
      )
    }
    if (chosen.indexOf(place) !== chosen.lastIndexOf(place)) {
      throw new Error(`${part.quiz}: heading ${place} is chosen twice`)
    }
    for (let above = choices[place - 1]!.within; above !== null; above = choices[above]!.within) {
      if (chosen.includes(above + 1)) {
        throw new Error(
          `${part.quiz}: heading ${place} stands under heading ${above + 1}, which is chosen and comes whole`,
        )
      }
    }
  }
  return [...chosen].sort((one, other) => one - other).map(place => choices[place - 1]!)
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

/** Builds one paper with its own values: the whole quiz, or an exam's parts one after another, each
 * its quiz's opening text and then its chosen headings. An exam of more than one quiz keys each
 * question by quiz and question, since two quizzes may give questions the same id. */
export function composePaper(
  printing: Pick<Printing, 'code' | 'title' | 'parts'>,
  sources: QuizSource[],
  paper: Pick<PrintingPaper, 'number' | 'values'>,
): ComposedPaper {
  checkParts(printing.parts)
  if (sources.length !== printing.parts.length) {
    throw new Error('a printing has one quiz for each of its parts')
  }
  const questions = new Map<string, PaperQuestion>()
  const prompts = new Map<string, string>()
  const options = new Map<string, string[]>()
  const blocks = printing.parts.flatMap((part, index) => {
    const source = sources[index]!
    const quiz = materialize(source, paper.values[index]!)
    const keyed = (block: Block): PaperContent['blocks'][number] => {
      if (block.kind !== 'question') return block
      const key =
        printing.parts.length > 1 ? `${source.slug}/${block.question.id}` : block.question.id
      questions.set(key, block.question)
      prompts.set(key, block.prompt.map(run => run.text).join(''))
      options.set(
        key,
        block.options.map(option => option.map(run => run.text).join('')),
      )
      return { ...block, key }
    }
    if (part.chosen === undefined) return paperBlocks(quiz).map(keyed)
    const { opening, choices } = examParts(quiz)
    return [...opening, ...chosenParts(part, choices).flatMap(choice => choice.blocks)].map(keyed)
  })
  if (!questions.size) throw new Error('the chosen headings hold no question between them')
  return {
    questions,
    prompts,
    options,
    content: {
      label: paperLabel(printing.code, paper.number),
      code: `PL1:${printing.code}:${paper.number}`,
      title: printing.title,
      blocks,
    },
  }
}
