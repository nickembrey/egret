/** Whether a quiz comes through its form as it was. */
import { plainly } from '../../shared/errors'
import { paperBlocks } from '../blocks'
import type { QuizFiles } from '../files'
import { parseQuiz } from '../parse'
import type { QuizSource } from '../quiz'
import { drawValues, materialize } from '../values'
import { type QuizForm, quizForm } from './form'
import { read } from './from-files'
import { write } from './to-files'

/** Refuses a form that, written as a quiz's files, would be read back with other questions than it
 * has: text above a question that opens a listing and does not close it, for one, takes in the
 * question after it. */
export function checkKept(slug: string, form: QuizForm, files: QuizFiles): void {
  const asked = (one: QuizForm) =>
    JSON.stringify(
      one.questions.map(({ id, kind, prompt, options }) => [
        id,
        kind,
        prompt.trim(),
        options?.map(option => option.trim()),
      ]),
    )
  let back: string
  try {
    back = asked(read(slug, files))
  } catch (error) {
    throw new Error(`as it stands this quiz could not be opened again: ${plainly(error).message}`)
  }
  if (back !== asked(form)) {
    throw new Error(
      'as it stands a question would be lost: some text, or a choice, takes in what comes after it. Look for ``` that is not closed.',
    )
  }
}

/** What two versions of a quiz must share to be the same quiz: what a paper prints and how it is
 * graded, for the smallest values it draws and for others, and the values themselves. */
function essence(source: QuizSource): string {
  const papers = [0, 0.37, 0.81].map(share => {
    const quiz = materialize(
      source,
      drawValues(source, most => Math.floor(most * share)),
    )
    return [
      quiz.questions.map(one => ({ ...one, points: one.points ?? 1 })),
      quiz.values,
      paperBlocks({
        ...quiz,
        questions: quiz.questions.map(one => ({ ...one, points: one.points ?? 1 })),
      }),
    ]
  })
  return JSON.stringify([
    source.title,
    papers,
    [...(source.values?.variables ?? [])].sort((one, other) => one.name.localeCompare(other.name)),
  ])
}

/** The form of a quiz, or why it has none. A quiz has one only when writing it back from the form
 * gives the same quiz. */
export function formOf(slug: string, files: QuizFiles): { form: QuizForm } | { why: string } {
  try {
    const form = quizForm.parse(read(slug, files))
    const back = write(slug, form, files)
    if (back.lesson === files.lesson && back.values === files.values && back.meta === files.meta) {
      return { form }
    }
    const same =
      essence(parseQuiz(slug, files.lesson, files.values, files.meta)) ===
      essence(parseQuiz(slug, back.lesson, back.values, back.meta))
    return same ? { form } : { why: 'editing it on the paper would change how it prints' }
  } catch (error) {
    return { why: plainly(error).message }
  }
}
