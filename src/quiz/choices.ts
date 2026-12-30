/** The boxes that a question is answered in by a tick. */
import type { PaperQuestion } from './quiz'

/** A true-false question's two tick boxes, in the order they are printed and read. */
const TRUE_FALSE = ['True', 'False']

/** Whether a question is answered by ticking a printed box, and not by writing a number. */
export const hasTickBoxes = (
  question: PaperQuestion,
): question is Exclude<PaperQuestion, { kind: 'numeric' }> => question.kind !== 'numeric'

/** The words beside each of a question's tick boxes; a number has none. */
export function choicesOf(question: PaperQuestion): string[] {
  if (question.kind === 'multiple-choice') return question.options
  return question.kind === 'true-false' ? TRUE_FALSE : []
}

/** The place, from 0, of the tick box that is a question's right answer; a number has none. */
export function rightChoice(question: PaperQuestion): number | null {
  if (question.kind === 'multiple-choice') return question.answerIndex
  if (question.kind === 'true-false') return question.answer ? 0 : 1
  return null
}
