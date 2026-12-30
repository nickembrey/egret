import assert from 'node:assert/strict'
import test from 'node:test'
import type { FormQuestion, FormValue, QuizForm } from '../../src/quiz/editor/form'
import { requireSameQuestions } from '../../src/quiz/editor/same-quiz'
import { filesFromForm } from '../../src/quiz/editor/to-files'
import { parseQuiz } from '../../src/quiz/parse'
import { formOf, oneToThree, openedForm } from '../support/forms'

const WORDS = [
  'What does cout << "hi" print?',
  'a } b',
  '&quot; &amp; &',
  'back\\\\slash \\" end',
  '',
  '[[n]] {x="y"}',
  '::: x',
  '# a',
  '`"`',
]

/** A quiz that has the same words as a question with choices, as one of the choices, and as a
 * question that asks for a number. No answer or points are given for the first. */
const quizSaying = (words: string, values: FormValue[]): QuizForm => ({
  title: 'T',
  questions: [
    {
      id: 'a',
      kind: 'multiple-choice',
      above: [{ kind: 'code', text: 'x;', lang: 'cpp' }],
      prompt: words,
      options: [words, 'b'],
      answer: '',
      points: '',
    },
    {
      id: 'b',
      kind: 'numeric',
      above: [{ kind: 'text', text: 'Next.' }],
      prompt: words,
      answer: '4',
      tolerance: '0',
      points: '2',
    },
  ],
  end: [{ kind: 'text', text: 'End.' }],
  values,
})

const textsOf = (parts: QuizForm['end']) => parts.map(part => part.text)

/** What was typed for a question. */
const typedFor = ({ above, prompt, options, answer, points }: FormQuestion) => ({
  above: textsOf(above),
  prompt,
  options,
  answer,
  points,
})

test('whatever is typed is there when the quiz is opened again, ready to be printed or not', () => {
  for (const values of [[], oneToThree]) {
    for (const words of WORDS) {
      const form = quizSaying(words, values)
      const files = filesFromForm('t', form, null)
      requireSameQuestions('t', form, files)
      const { questions, end } = openedForm('t', files)
      assert.deepEqual(questions.map(typedFor), form.questions.map(typedFor), words)
      assert.deepEqual(textsOf(end), ['End.'], words)
    }
  }
})

test('numbers half typed stay as typed', () => {
  const values: FormValue[] = [
    { kind: 'number', name: 'n', label: 'N', min: '', max: '1x', step: '' },
  ]
  const files = filesFromForm('t', { title: 'T', questions: [], end: [], values }, null)
  assert.deepEqual(openedForm('t', files).values, values)
})

test('a listing opened above a question and not closed is refused, as it would take the question in', () => {
  const form = formOf({ above: [{ kind: 'text', text: '```\nint x;' }] })
  assert.throws(
    () => requireSameQuestions('t', form, filesFromForm('t', form, null)),
    /would be lost/,
  )
})

/** The question of a form as it is when the form's files are opened again. */
function openedAgain(form: QuizForm): FormQuestion {
  const files = filesFromForm('t', form, null)
  // They are the files of a quiz that papers can be made of.
  assert.equal(parseQuiz('t', files.lesson, files.values, files.meta).title, 'T')
  return openedForm('t', files).questions[0]!
}

test("a question's words that the quiz's text cannot hold are kept beside its values", () => {
  const prompt = 'What does cout << "[[n]]" print, {in} braces?'
  const question = openedAgain(formOf({ prompt, answer: '[[n]] + 1' }, oneToThree))
  assert.equal(question.prompt, prompt)
  assert.equal(question.options, undefined)
  // A formula needs no brackets around the values it names.
  assert.equal(question.answer, 'n + 1')
})

test("choices that the quiz's text cannot hold are kept beside its values", () => {
  const options = ['`a`', '#include <iostream>', '*x*']
  const asked = { kind: 'multiple-choice', prompt: 'Pick [[n]]', options, answer: '1' } as const
  const question = openedAgain(formOf(asked, oneToThree))
  assert.equal(question.prompt, 'Pick [[n]]')
  assert.deepEqual(question.options, options)
  assert.equal(question.answer, '1')
})
