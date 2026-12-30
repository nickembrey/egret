/** Whether a quiz comes through its form as it was. */
import { readableError } from '../../shared/errors'
import { paperBlocks } from '../blocks'
import type { QuizFiles } from '../files'
import { parseQuiz } from '../parse'
import { pointsOf, type QuizSource } from '../quiz'
import { drawValues, materialize } from '../values'
import { type QuizForm, quizForm } from './form'
import { formFromFiles } from './from-files'
import { filesFromForm } from './to-files'

/** Refuses a form that, written as a quiz's files, would be read back with other questions than it
 * has: text above a question that opens a listing and does not close it, for one, takes in the
 * question after it. */
export function requireSameQuestions(slug: string, form: QuizForm, files: QuizFiles): void {
  let readBack: QuizForm
  try {
    readBack = formFromFiles(slug, files)
  } catch (error) {
    const { message } = readableError(error)
    throw new Error(`as it stands this quiz could not be opened again: ${message}`)
  }
  if (questionsIn(readBack) !== questionsIn(form)) {
    throw new Error(
      'as it stands a question would be lost: some text, or a choice, takes in what comes after it. Look for ``` that is not closed.',
    )
  }
}

/** The questions of a form, to compare with those of another. */
function questionsIn(form: QuizForm): string {
  const questions = form.questions.map(({ id, kind, prompt, options }) => [
    id,
    kind,
    prompt.trim(),
    options?.map(option => option.trim()),
  ])
  return JSON.stringify(questions)
}

/** What two versions of a quiz must share to be the same quiz: what a paper prints and how it is
 * graded, for the smallest values it draws and for others, and the values themselves. */
function whatThePaperShows(source: QuizSource): string {
  const papers = [0, 0.37, 0.81].map(share => {
    const quiz = materialize(
      source,
      drawValues(source, most => Math.floor(most * share)),
    )
    const questions = quiz.questions.map(one => ({ ...one, points: pointsOf(one) }))
    return [questions, quiz.values, paperBlocks({ ...quiz, questions })]
  })
  return JSON.stringify([
    source.title,
    papers,
    [...(source.values?.variables ?? [])].sort((one, other) => one.name.localeCompare(other.name)),
  ])
}

/** The form of a quiz, or why it has none. A quiz has one only when writing it back from the form
 * gives the same quiz. */
export function openAsForm(slug: string, files: QuizFiles): { form: QuizForm } | { why: string } {
  try {
    const form = quizForm.parse(formFromFiles(slug, files))
    const back = filesFromForm(slug, form, files)
    if (back.lesson === files.lesson && back.values === files.values && back.meta === files.meta) {
      return { form }
    }
    const same =
      whatThePaperShows(parseQuiz(slug, files.lesson, files.values, files.meta)) ===
      whatThePaperShows(parseQuiz(slug, back.lesson, back.values, back.meta))
    return same ? { form } : { why: 'editing it on the paper would change how it prints' }
  } catch (error) {
    return { why: readableError(error).message }
  }
}
