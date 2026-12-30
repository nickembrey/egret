/** Made-up quizzes in the form in which the designer edits them. */
import assert from 'node:assert/strict'
import type { FormQuestion, FormValue, QuizForm } from '../../src/quiz/editor/form'
import { openAsForm } from '../../src/quiz/editor/same-quiz'
import type { QuizFiles } from '../../src/quiz/files'

/** The values of a quiz whose papers each draw one number, n: 1, 2 or 3. */
export const oneToThree: FormValue[] = [
  { kind: 'number', name: 'n', label: 'N', min: '1', max: '3', step: '1' },
]

/** A quiz of one question, which asks for a number unless `question` says otherwise. */
export const formOf = (
  question: Partial<FormQuestion> = {},
  values: FormValue[] = [],
): QuizForm => ({
  title: 'T',
  questions: [
    {
      id: 'a',
      kind: 'numeric',
      above: [],
      prompt: 'How many?',
      answer: '1',
      tolerance: '0',
      points: '1',
      ...question,
    },
  ],
  end: [],
  values,
})

/** The form of a quiz that has one. */
export function openedForm(slug: string, files: QuizFiles): QuizForm {
  const opened = openAsForm(slug, files)
  return 'form' in opened ? opened.form : assert.fail(opened.why)
}
