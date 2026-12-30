import assert from 'node:assert/strict'
import test from 'node:test'
import { examPartsFrom } from '../../src/commands/exam'
import { headingLines } from '../../src/commands/headings'
import { examData, partlyPrintable, questionBeforeHeadings } from '../support/exams'
import { numeric } from '../support/lessons'
import { quizIn, quizOf } from '../support/quizzes'

test('the headings command lists what an exam can choose, each with its number and questions', async () => {
  const data = await examData()
  // A value that each paper draws for itself stays as the quiz writes it.
  assert.deepEqual(headingLines(await quizIn(data, 'arrays')), [
    '1\tArrays\t3 questions',
    '2\t  A. Indexing\t2 questions',
    '3\t    A.1 First\t1 question',
    '4\t    A.2 Last\t1 question',
    '5\t  B. Notes\t0 questions',
    '6\t  C. Length of [[size]]\t1 question',
    "An exam that takes any of these also carries the quiz's opening text.",
  ])
  assert.deepEqual(headingLines(await quizIn(data, 'sample-quiz')).slice(0, 2), [
    '1\t1. A counting loop (6 points)\t2 questions',
    '2\t2. Integer division (2 points)\t1 question',
  ])
})

test('a heading is set in by what it stands under, not by its size', () => {
  assert.deepEqual(headingLines(quizOf(['### X', numeric('a'), '## Y', numeric('b')])), [
    '1\tX\t1 question',
    '2\tY\t1 question',
  ])
})

test('the list says that no exam takes a question before the first heading', () => {
  assert.deepEqual(headingLines(questionBeforeHeadings()), [
    '1\tPart\t1 question',
    '2\t  Deep\t1 question',
    "An exam that takes any of these also carries the quiz's opening text.",
    "1 question stands before the quiz's first heading, under none: no exam takes it.",
  ])
})

test('a heading written over two lines takes one line of the list', () => {
  assert.deepEqual(headingLines(quizOf(['Two\nlines\n---', numeric('a')])), [
    '1\tTwo lines\t1 question',
  ])
})

test('a heading is listed also when it or what is under it cannot be printed', () => {
  assert.deepEqual(headingLines(partlyPrintable()), [
    '1\tArithmetic\t1 question',
    '2\tFurther reading\t1 question',
    '3\tSimulation\t1 question',
  ])
})

test('the parts of an exam are typed as a quiz and the numbers in its list', () => {
  assert.deepEqual(examPartsFrom(['arrays:1,3', 'plain:2']), [
    { quiz: 'arrays', chosen: [1, 3] },
    { quiz: 'plain', chosen: [2] },
  ])
  for (const wrong of ['arrays', 'arrays:', 'arrays:1,', 'arrays:a', ':1', 'arrays:1:2']) {
    assert.throws(() => examPartsFrom([wrong]), /name a quiz and its chosen headings/)
  }
})
