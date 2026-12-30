import assert from 'node:assert/strict'
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { gradePrinting } from '../../src/grades/grade-paper'
import { changeGrading } from '../../src/printing/change-grading'
import { addHistory } from '../../src/printing/history'
import type { GradingChange } from '../../src/quiz/quiz'
import { gradeOf } from '../support/grading'
import { historyOf, printingFolder } from '../support/printings'
import { answeredPapers, gradingChanges } from '../support/regrading'

// The history is the only place that changes of grading are kept, so it is what papers are graded
// by.

const divisionWorth = (points: number) => ({ questions: { division: { points } } })

/** The two answered papers, of 10 points each, of which the division has 2. `worth` gives the
 * division other points, and `possible` says how many the first paper has now. */
async function papersToRegrade() {
  const { data, code } = await answeredPapers()
  const file = join(printingFolder(data, code), 'history.jsonl')
  const worth = (points: number) => changeGrading(data, code, 'sample-quiz', divisionWorth(points))
  const possible = async () => (await gradeOf(data, code)).possible
  return { data, code, file, worth, possible }
}

/** A line as the history has for a change of grading, with this in it. */
const lineWith = (inside: string) =>
  `{"at":"2026-01-01T00:00:00.000Z","event":"grading-changed",${inside}}\n`

test('each change is in the history whole, in order, with what it replaced', async () => {
  const { data, code } = await papersToRegrade()
  const changes: Array<{ change: GradingChange; replaced: GradingChange }> = [
    {
      change: { ...divisionWorth(5), formulas: { quotient: 'ceil(dividend / 5)' } },
      // What the quiz itself says, the first time.
      replaced: { ...divisionWorth(2), formulas: { quotient: 'floor(dividend / 5)' } },
    },
    {
      change: { questions: { division: { tolerance: 1 } } },
      replaced: { questions: { division: { tolerance: 0 } } },
    },
    {
      change: { questions: { keyword: { answer: 0 }, 'while-zero': { answer: false, points: 2 } } },
      replaced: {
        questions: { keyword: { answer: 1 }, 'while-zero': { answer: true, points: 1 } },
      },
    },
    {
      change: { questions: { division: { tolerance: 0 } } },
      replaced: { questions: { division: { tolerance: 1 } } },
    },
  ]
  for (const { change } of changes) await changeGrading(data, code, 'sample-quiz', change)
  const lines = await gradingChanges(data, code)
  assert.deepEqual(
    lines.map(({ change, replaced }) => ({ change, replaced })),
    changes,
  )
  for (const { at, quiz } of lines) {
    assert.equal(typeof at, 'string')
    assert.equal(quiz, 'sample-quiz')
  }
})

test('changes made at the same time are each kept in turn', async () => {
  const { data, code, worth, possible } = await papersToRegrade()
  assert.deepEqual(await Promise.all([worth(4), worth(6), worth(8)]), [true, true, true])
  assert.equal(await possible(), 16)
  const changes = (await gradingChanges(data, code)).map(line => line.change)
  assert.deepEqual(changes, [4, 6, 8].map(divisionWorth))
})

test('long additions to the history at the same time are each written whole', async () => {
  const { data, code, worth, possible } = await papersToRegrade()
  const name = 'x'.repeat(700_000)
  await Promise.all([
    addHistory(data, code, [
      { event: 'name', paper: 1, name },
      { event: 'name', paper: 2, name },
    ]),
    worth(9),
    addHistory(data, code, [{ event: 'name', paper: 1, name }]),
    worth(7),
  ])
  const events = (await historyOf(data, code)).slice(-5).map(line => line.event)
  assert.deepEqual(events.sort(), ['grading-changed', 'grading-changed', 'name', 'name', 'name'])
  assert.equal(await possible(), 15)
})

test('a change written into the history by hand is in force, as any other', async () => {
  const { file, possible } = await papersToRegrade()
  await appendFile(
    file,
    lineWith('"quiz":"sample-quiz","change":{"questions":{"division":{"points":3}}}'),
  )
  assert.equal(await possible(), 11)
})

test('a line that was not written whole records nothing, and the next starts on its own', async () => {
  const { file, worth, possible } = await papersToRegrade()
  await worth(3)
  // What a stop in the middle of writing leaves.
  await appendFile(
    file,
    '{"at":"2026-01-01T00:00:00.000Z","event":"grading-changed","quiz":"sample-quiz","change":{"questions":{"division":{"poi',
  )
  assert.equal(await possible(), 11)
  assert.equal(await worth(5), true)
  assert.equal(await possible(), 13)
  const lines = (await readFile(file, 'utf8')).split('\n')
  assert.deepEqual(
    lines.slice(-3).map(line => line.slice(0, 2)),
    ['{"', '{"', ''],
  )
})

test('a change that cannot be made stops the grading, and is said with its line', async () => {
  const { data, code, file } = await papersToRegrade()
  const before = await readFile(file, 'utf8')
  const place = before.split('\n').length
  const noRules = /line \d+ of its history cannot be made: a change of grading gives rules/
  for (const [inside, reason] of [
    ['"quiz":"sample-quiz"', noRules],
    ['"quiz":"sample-quiz","change":[]', noRules],
    ['"quiz":"sample-quiz","change":{"lesson":"x"}', noRules],
    [
      '"quiz":"sample-quiz","change":{"questions":{"gone":{"points":3}}}',
      /cannot be made: sample-quiz has no question gone/,
    ],
    [
      '"quiz":"sample-quiz","change":{"questions":{"division":{"points":"3"}}}',
      /cannot be made: question division: points are a number/,
    ],
    ['"quiz":"other","change":{}', /is of other, which the printing is not made of/],
    ['"change":{}', /names no quiz/],
  ] as const) {
    await writeFile(file, before + lineWith(inside))
    // How the papers are to be graded is not known, so none is.
    await assert.rejects(gradePrinting(data, code), reason)
    await assert.rejects(gradePrinting(data, code), new RegExp(`line ${place} of its history`))
  }
})
