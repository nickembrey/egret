import assert from 'node:assert/strict'
import test from 'node:test'
import { requireAnswerFits } from '../../src/paper/answer-fits'
import { materialize } from '../../src/quiz/values'
import { numeric } from '../support/lessons'
import { quizOf } from '../support/quizzes'

/** Checks that a number graded as right can be written in the cells a paper gives an answer. */
function requireFits(answer: string, tolerance = '0'): void {
  const question = numeric('n', { prompt: 'How much?', answer, tolerance })
  requireAnswerFits(materialize(quizOf(['# Quiz', question]), {}).questions[0]!)
}

const DOES_NOT_FIT = /does not fit the 6 cells/

test('an answer with too many digits for the cells is refused', () => {
  assert.throws(() => requireFits('1234567'), DOES_NOT_FIT)
  // A cell takes no letter, so 1e6 is not a way to write a million.
  assert.throws(() => requireFits('1000000'), DOES_NOT_FIT)
})

test('an answer fits when a number within its tolerance does', () => {
  // 3.14 is near enough to be right.
  requireFits('3.141593', '0.01')
  assert.throws(() => requireFits('3.141593', '0.000001'), DOES_NOT_FIT)
  // 999999 is within one of a million.
  requireFits('1000000', '1')
})

test('an answer fits when it does without the nought before its decimal point', () => {
  requireFits('0.12345')
})
