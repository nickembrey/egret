/** What is written of a quiz, whether or not it is saved. */
import type { QuizForEditor } from '../../src/course/quiz-list'
import type { QuizForm } from '../../src/quiz/editor/form'

/** The three files of a quiz, as text. */
export interface QuizText {
  lesson: string
  /** Empty when every paper is the same. */
  values: string
  meta: string | null
}

/** A quiz the designer covers is written on its paper, which gives its form. Any other is edited as
 * text. */
type Written = { form: QuizForm } | { text: QuizText }

/** What holds the quiz as it is now written: the designer or the boxes of its text change it, and
 * what saves it and what draws its paper read it. */
export interface Draft {
  written: Written
}

export const textOf = ({ lesson, values, meta }: QuizForEditor): QuizText => ({
  lesson,
  values: values ?? '',
  meta,
})

/** The draft as it is sent to Egret. */
export function draftToSend({ written }: Draft): object {
  if ('form' in written) return { form: written.form }
  const { lesson, values, meta } = written.text
  return { lesson, values: values.trim() ? values : null, meta }
}

/** Whether papers of it draw any numbers. */
export const drawsNumbers = ({ written }: Draft): boolean =>
  'form' in written ? written.form.values.length > 0 : written.text.values.trim() !== ''
