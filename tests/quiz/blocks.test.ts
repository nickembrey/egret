import assert from 'node:assert/strict'
import test from 'node:test'
import type { QuizValues } from '../../src/praxis/quiz-values.js'
import { type Block, paperBlocks } from '../../src/quiz/blocks'
import type { QuizSource } from '../../src/quiz/quiz'
import { materialize } from '../../src/quiz/values'
import { numeric } from '../support/lessons'
import { quizOf } from '../support/quizzes'

const blocksOf = (quiz: QuizSource, values: QuizValues = {}): Block[] =>
  paperBlocks(materialize(quiz, values))

/** The words of a paper's headings and paragraphs, when it draws these values. */
const wordsOf = (quiz: QuizSource, values?: QuizValues): string[] =>
  blocksOf(quiz, values).flatMap(block =>
    'inlines' in block ? [block.inlines.map(run => run.text).join('')] : [],
  )

test('a paper has the whole quiz in order, a question before the first heading in its place', () => {
  const blocks = blocksOf(quizOf([numeric('warm-up'), '## Part A', numeric('a')]))
  assert.deepEqual(
    blocks.map(block => (block.kind === 'question' ? block.question.id : block.kind)),
    ['warm-up', 'heading', 'a'],
  )
})

test('a list keeps its first number, and words keep their bold and code, whatever ends the lines', () => {
  // Windows ends a line with two characters, \r and \n.
  const text = '4. fourth\r\n5. fifth\r\n\r\n---\r\n\r\nSay **this** and `x`.\r\n\r\n'
  const [list, rule, paragraph] = blocksOf(quizOf([text + numeric('n')]))
  assert.deepEqual(list, {
    kind: 'list',
    ordered: true,
    start: 4,
    items: [[{ text: 'fourth' }], [{ text: 'fifth' }]],
  })
  assert.deepEqual(rule, { kind: 'rule' })
  assert.deepEqual(paragraph, {
    kind: 'paragraph',
    inlines: [
      { text: 'Say ' },
      { bold: true, text: 'this' },
      { text: ' and ' },
      { code: true, text: 'x' },
      { text: '.' },
    ],
  })
})

/** Each paper draws `variant` and shows it. The answer of question n is worked out from it. */
const VALUES = {
  variables: [
    { name: 'variant', label: 'v', kind: 'number', min: 1, max: 2, step: 1 },
    { name: 'twice', label: 't', kind: 'calculated', formula: 'variant * 2' },
  ],
  introduction: 'Use [[variant]].',
  questions: { n: { answerVariable: 'twice' } },
}

test("a paper's values stand in its introduction and its headings", () => {
  const quiz = quizOf(['# Form [[variant]]', numeric('n')], { values: VALUES })
  assert.deepEqual(wordsOf(quiz, { variant: 2 }), ['Use 2.', 'Form 2'])
})

// C++ writes attributes in such brackets.
test('brackets that name no value of the quiz stay as written', () => {
  const quiz = quizOf(['Mark it [[nodiscard]].', numeric('n')])
  assert.deepEqual(wordsOf(quiz), ['Mark it [[nodiscard]].'])
})

test('a value that only an answer is worked out from is never shown', () => {
  const quiz = quizOf(['Write \\[\\[twice\\]\\] here.', numeric('n')], { values: VALUES })
  assert.deepEqual(wordsOf(quiz, { variant: 2 }), ['Use 2.', 'Write [[twice]] here.'])
})
