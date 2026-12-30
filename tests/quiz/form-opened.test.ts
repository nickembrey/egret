import assert from 'node:assert/strict'
import test from 'node:test'
import type { QuizForm } from '../../src/quiz/editor/form'
import { openAsForm } from '../../src/quiz/editor/same-quiz'
import { filesFromForm } from '../../src/quiz/editor/to-files'
import { type QuizFiles, readQuizFiles } from '../../src/quiz/files'
import { sampleData } from '../support/data'
import { openedForm } from '../support/forms'

const filesOf = (lesson: string, values?: object): QuizFiles => ({
  lesson,
  values: values ? JSON.stringify(values) : null,
  meta: null,
})

/** A form without what it keeps of the files it was read from. */
const withoutKept = (form: QuizForm) => ({
  ...form,
  questions: form.questions.map(({ kept: _kept, ...question }) => question),
})

test('the files written from a form open as the same form', async () => {
  const files = await readQuizFiles(await sampleData(), 'sample-quiz')
  const form = openedForm('sample-quiz', files)
  const again = openedForm('sample-quiz', filesFromForm('sample-quiz', form, files))
  assert.deepEqual(withoutKept(again), withoutKept(form))
})

test('text and code around a question are read apart, a listing with a fence in it included', () => {
  const lesson = [
    '# T\n\nBefore.',
    '````md\n```\ninner\n```\n````',
    ':::numeric{id="a" prompt="One & two?" answer="3" tolerance="0.5" points="2"}\n:::',
    'After.\n',
  ]
  const { questions, end } = openedForm('t', filesOf(lesson.join('\n\n')))
  assert.deepEqual(
    questions[0]!.above.map(part => [part.kind, part.text]),
    [
      ['text', '# T\n\nBefore.'],
      ['code', '```\ninner\n```'],
    ],
  )
  assert.deepEqual(
    end.map(part => part.text),
    ['After.'],
  )
})

test('a quiz the form does not cover has none, and the reason is told', () => {
  const whyNot = (lesson: string) => {
    const opened = openAsForm('t', filesOf(lesson))
    return 'why' in opened ? opened.why : assert.fail('it has a form')
  }
  assert.match(whyNot(':::text{id="a" prompt="Say" answer="x"}\n:::\n'), /text question/)
  assert.match(
    whyNot('# Broken\n\n:::numeric{id="a" prompt="x" answer="1"\n:::\n'),
    /not written as Egret reads one/,
  )
})

test('an introduction kept with the values is read as the first text above the questions', () => {
  const lesson = ':::numeric{id="a" prompt="Double it?" answer="1"}\n:::\n'
  const files = filesOf(lesson, {
    variables: [
      { kind: 'number', name: 'n', label: 'N', min: 1, max: 3, step: 1 },
      { kind: 'calculated', name: 'd', label: 'D', formula: 'n * 2' },
    ],
    introduction: 'Take [[n]].',
    questions: { a: { answerVariable: 'd' } },
  })
  const [question] = openedForm('t', files).questions
  assert.equal(question!.above[0]!.text, 'Take [[n]].')
  // A value that only answers this question is shown as its formula.
  assert.equal(question!.answer, 'n * 2')
})
