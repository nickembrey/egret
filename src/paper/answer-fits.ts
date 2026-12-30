/** Whether a right answer can be written in the cells a paper gives a number. */
import { gradeSubmission } from '../praxis/lesson.js'
import { CELLS } from '../quiz/notation'
import type { PaperQuestion } from '../quiz/quiz'

type NumericQuestion = Extract<PaperQuestion, { kind: 'numeric' }>

/** Refuses a number question when nothing Praxis grades as right can be written in the cells every
 * number gets. Praxis's own grader says which of the numbers tried are right. */
export function requireAnswerFits(question: PaperQuestion): void {
  if (question.kind !== 'numeric') return
  const fits = shortWritings(question).some(
    text =>
      text.length <= CELLS &&
      /^-?\d*\.?\d+$/.test(text) &&
      gradeSubmission([question], { [question.id]: text }).perQuestion[question.id] === true,
  )
  if (!fits) {
    throw new Error(
      `question ${question.id}: the answer ${question.answer} does not fit the ${CELLS} cells a number is written in`,
    )
  }
}

/** The answer, and for nought to five decimal places the shortest numbers of that many places at or
 * beside each end of what the tolerance allows. A cell takes a digit, a minus sign or a decimal
 * point, so each is tried with and without the nought before a decimal point. */
function shortWritings({ answer, tolerance }: NumericQuestion): string[] {
  const numbers = new Set([String(answer)])
  for (let places = 0; places <= 5; places++) {
    const low = Math.ceil((answer - tolerance) * 10 ** places)
    const high = Math.floor((answer + tolerance) * 10 ** places)
    // The ends' neighbours cover rounding in the arithmetic here.
    const tried = [nearestNought(low, high), low - 1, low, low + 1, high - 1, high, high + 1]
    for (const number of tried) numbers.add((number / 10 ** places).toFixed(places))
  }
  return [...numbers].flatMap(text => [text, text.replace(/^(-?)0\./, '$1.')])
}

/** The number nearest nought is the shortest to write. */
function nearestNought(low: number, high: number): number {
  if (low <= 0 && high >= 0) return 0
  return low > 0 ? low : high
}
