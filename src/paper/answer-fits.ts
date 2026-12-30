import { gradeSubmission } from '../praxis/lesson.js'
import { CELLS } from '../quiz/notation'
import type { PaperQuestion } from '../quiz/quiz'

/** Refuses a number question when nothing Praxis grades as right can be
 * written in the cells every number gets. A cell takes a digit, a minus sign
 * or a decimal point, so what is tried, for nought to five decimal places, is
 * the shortest number of that many places at or beside each end of what the
 * tolerance allows, and the answer itself, each with and without the nought
 * before a decimal point. Praxis's own grader says which of them are right. */
export function requireAnswerFits(question: PaperQuestion): void {
  if (question.kind !== 'numeric') return
  const { answer, tolerance } = question
  const ways = new Set<string>([String(answer)])
  for (let places = 0; places <= 5; places++) {
    const low = Math.ceil((answer - tolerance) * 10 ** places)
    const high = Math.floor((answer + tolerance) * 10 ** places)
    // The number nearest nought is the shortest to write; the ends' neighbours cover rounding in
    // the arithmetic here.
    for (const step of [
      low <= 0 && high >= 0 ? 0 : low > 0 ? low : high,
      low - 1,
      low,
      low + 1,
      high - 1,
      high,
      high + 1,
    ]) {
      ways.add((step / 10 ** places).toFixed(places))
    }
  }
  const fits = [...ways]
    .flatMap(text => [text, text.replace(/^(-?)0\./, '$1.')])
    .some(
      text =>
        text.length <= CELLS &&
        /^-?\d*\.?\d+$/.test(text) &&
        gradeSubmission([question], { [question.id]: text }).perQuestion[question.id] === true,
    )
  if (!fits) {
    throw new Error(
      `question ${question.id}: the answer ${answer} does not fit the ${CELLS} cells a number is written in`,
    )
  }
}
