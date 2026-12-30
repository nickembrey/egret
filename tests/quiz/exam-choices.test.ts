import assert from 'node:assert/strict'
import test from 'node:test'
import type { Block } from '../../src/quiz/blocks'
import { examParts } from '../../src/quiz/exam-choices'
import { materialize, materializeSmallest } from '../../src/quiz/values'
import { examData, questionBeforeHeadings } from '../support/exams'
import { numeric } from '../support/lessons'
import { quizIn, quizOf } from '../support/quizzes'

/** The titles of what an exam can choose of a quiz with this text. */
const titles = (parts: string[], title?: string): string[] =>
  examParts(materialize(quizOf(parts, { title }), {})).choices.map(choice => choice.title)

const wordsOf = (block: Block): string =>
  'inlines' in block ? block.inlines.map(run => run.text).join('') : block.kind

test('an exam can choose any heading of a quiz, a smaller one under another included', async () => {
  const arrays = await quizIn(await examData(), 'arrays')
  const { choices } = examParts(materializeSmallest(arrays))
  // Each heading's size, its questions, and the place of the heading it stands under.
  assert.deepEqual(
    choices.map(choice => [choice.title, choice.depth, choice.questions, choice.within]),
    [
      ['Arrays', 1, 3, null],
      ['A. Indexing', 2, 2, 0],
      ['A.1 First', 3, 1, 1],
      ['A.2 Last', 3, 1, 1],
      ['B. Notes', 2, 0, 0],
      ['C. Length of 3', 2, 1, 0],
    ],
  )
})

test('of a quiz without headings, an exam can choose each question', async () => {
  const plain = await quizIn(await examData(), 'plain')
  assert.deepEqual(
    examParts(materializeSmallest(plain)).choices.map(choice => [choice.title, choice.questions]),
    [
      ['How many?', 1],
      ['How many?', 1],
    ],
  )
})

// An exam has a title of its own, so a quiz's title is not on it. Which heading is the title is
// decided as Praxis decides it, which shows the title apart from the text.
test("the large heading that opens a quiz's text with its title cannot be chosen", () => {
  assert.deepEqual(titles(['#  *Mid*   term', '## A', numeric('a')], 'Mid term'), ['A'])
  assert.deepEqual(
    titles(['# Midterm', 'Round every answer.', '# Arithmetic', numeric('a')], 'Midterm'),
    ['Arithmetic'],
  )
})

test('a heading that opens the text in other words than the title can be chosen', () => {
  assert.deepEqual(titles(['# Answer in radians', numeric('a'), numeric('b')], 'Midterm'), [
    'Answer in radians',
  ])
  // Without a meta.json, the title is the name of the quiz's folder.
  assert.deepEqual(titles(['# Loops', numeric('a'), '# Arrays', numeric('b')]), ['Loops', 'Arrays'])
})

test("a heading in the title's words can be chosen when it is smaller or does not open the text", () => {
  assert.deepEqual(titles(['Opening.', '# Midterm', numeric('a')], 'Midterm'), ['Midterm'])
  assert.deepEqual(titles(['## Midterm', numeric('a'), '## Next', numeric('b')], 'Midterm'), [
    'Midterm',
    'Next',
  ])
})

test('a question before the first heading is under none, and is counted apart', () => {
  const { opening, loose, choices } = examParts(materialize(questionBeforeHeadings(), {}))
  assert.equal(opening.length, 1)
  assert.equal(loose, 1)
  assert.deepEqual(
    choices.map(choice => [choice.title, choice.questions]),
    [
      ['Part', 1],
      ['Deep', 1],
    ],
  )
})

/** The opening text of a quiz titled Quiz that has an introduction, and what an exam can choose of
 * it: each heading with its questions and the place of the heading it stands under. Praxis shows
 * the introduction and then the quiz's own text, as one text. */
function withIntroduction(introduction: string[], parts: string[]) {
  const values = {
    variables: [{ name: 'n', label: 'N', kind: 'number', min: 1, max: 2, step: 1 }],
    introduction: introduction.join('\n\n'),
    questions: {},
  }
  const quiz = quizOf(parts, { title: 'Quiz', values })
  const { opening, choices } = examParts(materialize(quiz, { n: 2 }))
  return {
    opening: opening.map(wordsOf),
    choices: choices.map(choice => [choice.title, choice.questions, choice.within]),
  }
}

test('after an introduction, the title no longer opens the text and can be chosen', () => {
  const { opening, choices } = withIntroduction(
    ['Use [[n]].', '## Instructions', 'Write clearly.'],
    ['# Quiz', 'Under it.', '### Arithmetic', numeric('b'), '### More', numeric('a')],
  )
  assert.deepEqual(opening, ['Use 2.'])
  // The introduction's heading can be chosen as any other. It ends where the larger one begins.
  assert.deepEqual(choices, [
    ['Instructions', 0, null],
    ['Quiz', 2, null],
    ['Arithmetic', 1, 1],
    ['More', 1, 1],
  ])
})

test('an introduction that opens with the title has it set aside', () => {
  const { opening, choices } = withIntroduction(
    ['# Quiz', 'Use [[n]].', '## Reference table', 'A table.'],
    ['Under it.', '## Arithmetic', numeric('b')],
  )
  assert.deepEqual(opening, ['Use 2.'])
  assert.deepEqual(choices, [
    ['Reference table', 0, null],
    ['Arithmetic', 1, null],
  ])
})
