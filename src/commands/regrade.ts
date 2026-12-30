import { changeGrading } from '../printing/change-grading'
import { loadPrinting } from '../printing/record'
import { currentGrading } from '../quiz/current-grading'
import type { GradingChange } from '../quiz/quiz'
import { isNotThere } from '../shared/errors'
import { PRINTING_FILES } from '../storage/paths'

/** A change of grading as the command line names it, a piece each: `answer:<question>=<value>`,
 * `from:<question>=<value's name>`, `tolerance:<question>=<number>`, `points:<question>=<number>`
 * and `formula:<value>=<formula>`. An answer is a number, the place of the right choice counted
 * from 0 as a lesson writes it, or true or false; `from` names the value of the quiz that is the
 * question's answer on each paper. */
export function gradingChangeFrom(named: string[]): GradingChange {
  // Kept by name as given, whatever the name: a question called __proto__ is only a name here.
  const questions = new Map<string, Record<string, number | boolean | string>>()
  const formulas = new Map<string, string>()
  for (const piece of named) {
    const found = /^(answer|from|tolerance|points|formula):([^=]+)=(.*)$/s.exec(piece)
    if (!found) {
      throw new Error(
        `${piece}: say a change as answer:<question>=<value>, from:<question>=<value's name>, tolerance:<question>=<number>, points:<question>=<number> or formula:<value>=<formula>`,
      )
    }
    const [, what, name, value] = found as unknown as [
      string,
      'answer' | 'from' | 'tolerance' | 'points' | 'formula',
      string,
      string,
    ]
    if (what === 'formula' ? formulas.has(name) : questions.get(name)?.[what] !== undefined) {
      throw new Error(`${piece}: the ${what} of ${name} is given twice`)
    }
    if (what === 'formula') {
      formulas.set(name, value)
      continue
    }
    if (what === 'from') {
      questions.set(name, { ...questions.get(name), from: value })
      continue
    }
    // A number is written in plain digits, as a lesson writes one.
    const said =
      what === 'answer' && (value === 'true' || value === 'false')
        ? value === 'true'
        : /^-?\d+(\.\d+)?$/.test(value)
          ? Number(value)
          : null
    if (said === null) {
      throw new Error(
        `${piece}: ${what === 'answer' ? 'an answer is a number in plain digits, or true or false' : `${what === 'points' ? 'points are' : 'a tolerance is'} a number in plain digits`}`,
      )
    }
    questions.set(name, { ...questions.get(name), [what]: said })
  }
  return { questions: Object.fromEntries(questions), formulas: Object.fromEntries(formulas) }
}

/** The `regrade` command. With no change named it says how the quiz of the printing is graded now,
 * a line for each question and each calculated value; with changes, it makes them and says whether
 * anything changed. */
export async function regrade(
  data: string,
  code: string,
  slug: string,
  named: string[],
): Promise<string[]> {
  const missing = (error: NodeJS.ErrnoException) => {
    throw isNotThere(error) && error.path?.endsWith(PRINTING_FILES.record)
      ? new Error(`there is no printing ${code} in ${data}`)
      : error
  }
  if (named.length) {
    return [
      (await changeGrading(data, code, slug, gradingChangeFrom(named)).catch(missing))
        ? `Printing ${code}: the grading of ${slug} is changed, and every paper is graded by it from now on. What it replaces stays in the printing's history.`
        : `Printing ${code}: ${slug} is graded that way already; nothing was changed.`,
    ]
  }
  const { printing, sources } = await loadPrinting(data, code).catch(missing)
  const index = printing.parts.findIndex(part => part.quiz === slug)
  if (index < 0) throw new Error(`printing ${code} is not made of the quiz ${slug}`)
  const { questions, formulas } = currentGrading(sources[index]!)
  // A choice's answer is its place counted from 0, as a lesson writes it and as a change gives it,
  // with the choice's words beside it.
  return [
    ...questions.map(question =>
      [
        `question ${question.id}`,
        question.kind,
        question.from
          ? `answer: the value ${question.from}`
          : `answer: ${question.answer}${question.kind === 'multiple-choice' ? ` (${question.options[question.answer as number]}; places count from 0)` : ''}`,
        ...(question.tolerance === null ? [] : [`tolerance: ${question.tolerance}`]),
        `points: ${question.points}`,
      ].join('\t'),
    ),
    ...formulas.map(value => `value ${value.name}\tformula: ${value.formula}`),
  ]
}
