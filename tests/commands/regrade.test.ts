import assert from 'node:assert/strict'
import test from 'node:test'
import { gradingChangeFrom } from '../../src/commands/grading-change-from'
import { regrade } from '../../src/commands/regrade'
import { loadPrinting } from '../../src/printing/record'
import { currentGrading } from '../../src/quiz/current-grading'
import { statuses } from '../support/grading'
import { answeredPapers } from '../support/regrading'

/** The two answered papers, and `say`: what the regrade command says of their quiz, when these
 * changes are typed after it. */
async function papersToRegrade() {
  const { data, code } = await answeredPapers()
  const say = (...changes: string[]) => regrade(data, code, 'sample-quiz', changes)
  return { data, code, say }
}

test('with no change typed, the regrade command says how the quiz is graded', async () => {
  const { say } = await papersToRegrade()
  assert.deepEqual(await say(), [
    'question loop-count\tnumeric\tanswer: the value count\ttolerance: 0\tpoints: 3',
    'question loop-last\tnumeric\tanswer: the value last\ttolerance: 0\tpoints: 3',
    'question division\tnumeric\tanswer: the value quotient\ttolerance: 0\tpoints: 2',
    'question keyword\tmultiple-choice\tanswer: 1 (break; places count from 0)\tpoints: 1',
    'question while-zero\ttrue-false\tanswer: true\tpoints: 1',
    'value count\tformula: ceil(limit / step)',
    'value last\tformula: (count - 1) * step',
    'value quotient\tformula: floor(dividend / 5)',
  ])
})

test('changes are typed one by one, and those of one question are joined', () => {
  const typed = [
    'answer:keyword=2',
    'points:keyword=1.5',
    'answer:while-zero=false',
    'tolerance:division=0.000000001',
    'from:loop-last=last',
    'formula:quotient=ceil(dividend / 5) + (1 = 1)',
  ]
  assert.deepEqual(gradingChangeFrom(typed), {
    questions: {
      keyword: { answer: 2, points: 1.5 },
      'while-zero': { answer: false },
      division: { tolerance: 1e-9 },
      'loop-last': { from: 'last' },
    },
    formulas: { quotient: 'ceil(dividend / 5) + (1 = 1)' },
  })
})

test('what is typed otherwise is refused, and so is the same thing given twice', () => {
  for (const wrong of [
    'keyword=2',
    'answer:keyword',
    'score:keyword=2',
    'points:keyword=many',
    'points:keyword=',
    'tolerance:division=true',
    'answer:keyword=second',
    'answer:keyword=0x10',
    'points:keyword=1e3',
    'answer:keyword= 2',
    'answer:while-zero=TRUE',
    'points:keyword=Infinity',
  ]) {
    assert.throws(() => gradingChangeFrom([wrong]), /say a change as|in plain digits/, wrong)
  }
  assert.throws(
    () => gradingChangeFrom(['points:keyword=2', 'points:keyword=3']),
    /the points of keyword is given twice/,
  )
})

test('a change is said to be made, or to be so already', async () => {
  const { data, code, say } = await papersToRegrade()
  const [made] = await say('answer:keyword=2', 'points:keyword=3')
  assert.match(made!, /the grading of sample-quiz is changed/)
  const [again] = await say('answer:keyword=2')
  assert.match(again!, /graded that way already; nothing was changed/)
  assert.equal(
    (await say())[3],
    'question keyword\tmultiple-choice\tanswer: 2 (return 0; places count from 0)\tpoints: 3',
  )
  assert.deepEqual(currentGrading((await loadPrinting(data, code)).sources[0]!).questions[3], {
    id: 'keyword',
    kind: 'multiple-choice',
    prompt: 'Which keyword leaves a loop immediately?',
    options: ['continue', 'break', 'return 0'],
    answer: 2,
    from: null,
    tolerance: null,
    points: 3,
  })
})

test('an answer is tied back to a value of the quiz by the name of the value', async () => {
  const { data, code, say } = await papersToRegrade()
  await say('from:division=dividend')
  assert.deepEqual(await say('from:division=quotient'), [
    `Printing ${code}: the grading of sample-quiz is changed, and every paper is graded by it from now on. What it replaces stays in the printing's history.`,
  ])
  assert.equal(
    (await say())[2],
    'question division\tnumeric\tanswer: the value quotient\ttolerance: 0\tpoints: 2',
  )
  assert.equal((await statuses(data, code)).division, 'correct')
})

test('a question, a quiz or a printing that is not there is said', async () => {
  const { data, code, say } = await papersToRegrade()
  // A word that means something to a program is only a name here.
  await assert.rejects(say('points:__proto__=9'), /sample-quiz has no question __proto__/)
  await assert.rejects(regrade(data, code, 'other', []), /is not made of the quiz other/)
  for (const changes of [['points:keyword=2'], []]) {
    await assert.rejects(regrade(data, 'ZZZZ', 'sample-quiz', changes), /there is no printing ZZZZ/)
  }
})
