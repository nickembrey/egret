/** The `regrade` command: says how a printed quiz is graded, and changes it. */
import { changeGrading } from '../printing/change-grading'
import { loadPrinting } from '../printing/record'
import { currentGrading, type GradedQuestion } from '../quiz/current-grading'
import { isNotThere } from '../shared/errors'
import { PRINTING_FILES } from '../storage/paths'
import type { Command } from './command'
import { gradingChangeFrom } from './grading-change-from'

export const regradeCommand: Command = {
  name: 'regrade',
  usage: 'regrade <printing> <quiz> [<change>...]',
  help: `\
  node dist/egret.mjs regrade <printing> <quiz>   say how a quiz of a printing is graded now: each question and calculated value
  node dist/egret.mjs regrade <printing> <quiz> <change>...
                                                  change it, and grade every paper of the printing by it: each change is one of
                                                    answer:<question>=<value>   a number, the place of the right choice from 0, or true or false
                                                    from:<question>=<value>     the value of the quiz that is its answer on each paper
                                                    tolerance:<question>=<number>     points:<question>=<number>
                                                    formula:<value>="<formula>"       the formula of a calculated value
                                                  as in  regrade K7AF loops points:q2=3 formula:count="ceil(limit / step)"`,

  accepts: ({ words }) => words.length >= 2,

  async run({ data, words: [code, slug, ...changes] }) {
    for (const line of await regrade(data, code!, slug!, changes)) console.log(line)
  },
}

/** With no change named, says how the quiz of the printing is graded now. With changes, makes them
 * and says whether anything changed. */
export async function regrade(
  data: string,
  code: string,
  slug: string,
  changes: string[],
): Promise<string[]> {
  try {
    if (!changes.length) return await gradingLines(data, code, slug)
    return (await changeGrading(data, code, slug, gradingChangeFrom(changes)))
      ? [
          `Printing ${code}: the grading of ${slug} is changed, and every paper is graded by it from now on. What it replaces stays in the printing's history.`,
        ]
      : [`Printing ${code}: ${slug} is graded that way already; nothing was changed.`]
  } catch (error) {
    const { path } = error as NodeJS.ErrnoException
    const noSuchPrinting = isNotThere(error) && path?.endsWith(PRINTING_FILES.record)
    throw noSuchPrinting ? new Error(`there is no printing ${code} in ${data}`) : error
  }
}

/** A line for each question and each calculated value. */
async function gradingLines(data: string, code: string, slug: string): Promise<string[]> {
  const { printing, sources } = await loadPrinting(data, code)
  const index = printing.parts.findIndex(part => part.quiz === slug)
  if (index < 0) throw new Error(`printing ${code} is not made of the quiz ${slug}`)
  const { questions, formulas } = currentGrading(sources[index]!)
  return [
    ...questions.map(question =>
      [
        `question ${question.id}`,
        question.kind,
        `answer: ${answerInWords(question)}`,
        ...(question.tolerance === null ? [] : [`tolerance: ${question.tolerance}`]),
        `points: ${question.points}`,
      ].join('\t'),
    ),
    ...formulas.map(value => `value ${value.name}\tformula: ${value.formula}`),
  ]
}

/** A choice's answer is its place counted from 0, as a lesson writes it and as a change gives it,
 * with the choice's words beside it. */
function answerInWords({ kind, from, answer, options }: GradedQuestion): string {
  if (from) return `the value ${from}`
  if (kind !== 'multiple-choice') return String(answer)
  return `${answer} (${options[answer as number]}; places count from 0)`
}
