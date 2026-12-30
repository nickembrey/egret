import assert from 'node:assert/strict'
import test from 'node:test'
import { changeGrading } from '../../src/printing/change-grading'
import type { GradingChange } from '../../src/quiz/quiz'
import { gradeOf } from '../support/grading'
import { historyOf } from '../support/printings'
import { answeredPapers } from '../support/regrading'

type Refused = [change: unknown, reason: RegExp]

/** Checks that each change is refused for its reason, and that nothing is written. */
async function areRefused(changes: Refused[], quiz = 'sample-quiz'): Promise<void> {
  const { data, code } = await answeredPapers()
  const before = await historyOf(data, code)
  for (const [change, reason] of changes) {
    // A change may come from outside, and so hold anything.
    await assert.rejects(changeGrading(data, code, quiz, change as GradingChange), reason)
  }
  assert.deepEqual(await historyOf(data, code), before)
  const { earned, possible } = await gradeOf(data, code)
  assert.deepEqual([earned, possible], [7, 10])
}

/** A change of one question's rule. */
const rule = (question: string, given: unknown) => ({ questions: { [question]: given } })

test('a change of what the quiz does not have is refused, and of another quiz', async () => {
  await areRefused([
    [rule('nothing', { points: 2 }), /sample-quiz has no question nothing/],
    [{ formulas: { nothing: '1' } }, /no calculated value nothing/],
    // A drawn value has no formula: it stays as each paper drew it.
    [{ formulas: { dividend: '20' } }, /no calculated value dividend/],
  ])
  await areRefused([[rule('division', { points: 2 }), /is not made of the quiz other/]], 'other')
})

test('an answer is given itself, or as the name of a value that can be the answer', async () => {
  const both = { answer: 4, from: 'quotient' }
  await areRefused([
    [rule('division', both), /given itself or as the name of a value, not both/],
    [rule('division', { from: 'nothing' }), /nothing/],
    // A number is no answer to a statement. The reason is in words, with no brackets of a program.
    [rule('while-zero', { from: 'quotient' }), /^Error: [^\[{]+$/],
    [rule('division', { from: 7 }), /a value is named in text/],
  ])
})

test('a rule that does not fit the kind of its question is refused', async () => {
  await areRefused([
    [rule('keyword', { answer: 3 }), /the place of one of its 3 choices, counted from 0/],
    [rule('keyword', { answer: 1.5 }), /the place of one of its 3 choices/],
    [rule('keyword', { answer: true }), /the place of one of its 3 choices/],
    [rule('while-zero', { answer: 1 }), /its answer is true or false/],
    [rule('keyword', { tolerance: 1 }), /only a numeric question has a tolerance/],
  ])
})

test('points and tolerances are numbers that a quiz could have', async () => {
  await areRefused([
    [rule('division', { tolerance: -1 }), /nought or more/],
    [rule('division', { tolerance: Number.POSITIVE_INFINITY }), /nought or more/],
    [rule('division', { points: 0 }), /above nought/],
    [rule('division', { points: Number.NaN }), /above nought/],
    [rule('division', { points: 1e308 }), /at most 1000000/],
    [rule('division', { points: 0.33333333 }), /no more than six decimal places/],
  ])
})

test('a formula that does not work out is refused, with the reason in words', async () => {
  const inWords = /^Error: the formula of quotient: [^\[{]+$/
  await areRefused([
    [{ formulas: { quotient: 'dividend +' } }, inWords],
    [{ formulas: { quotient: 'nothing * 2' } }, inWords],
    [{ formulas: { quotient: '' } }, inWords],
    [{ formulas: { count: 'step - 2', last: '100 / count' } }, /^Error: [^\[{]+$/],
  ])
})

test('a change that says more than rules and formulas is refused', async () => {
  const another = { prompt: 'Another question?' }
  await areRefused([
    [rule('division', another), /a rule gives an answer, a tolerance or points/],
    [rule('division', null), /a rule gives an answer/],
    [{ lesson: 'Another quiz.' }, /and nothing else/],
    [[], /and nothing else/],
    [{ questions: [] }, /and nothing else/],
  ])
})

test('a change is tried on every paper, not on the first alone', async () => {
  // The first paper's answer would be 4, and the second's 1200004.
  const formulas = { quotient: '(21 - dividend) * 300000 + 4' }
  await areRefused([[{ formulas }, /does not fit the 6 cells/]])
})
