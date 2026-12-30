import assert from 'node:assert/strict'
import test from 'node:test'
import { canBeWritten, saveCorrections } from '../../src/grades/corrections'
import { loadResults } from '../../src/grades/results'
import type { PaperQuestion } from '../../src/quiz/quiz'
import type { Reading } from '../../src/scan/reading'
import { sampleData } from '../support/data'
import { chances, gradesLines, setReadings, statuses } from '../support/grading'
import { historyOf, print } from '../support/printings'
import { readPrinted } from '../support/scans'

/** A paper whose right answers are 3, 8 and 4, the second choice and True, scanned unmarked, and
 * `say`: what the instructor says is written on it. */
async function scannedPaper() {
  const data = await sampleData()
  // Limit 9, step 4 and dividend 21.
  const { code } = await print(data, { draws: [0, 2, 4] })
  await readPrinted(data, code)
  const say = (corrections: Record<string, string | null>, name?: string) =>
    saveCorrections(data, code, 1, { corrections, ...(name === undefined ? {} : { name }) })
  const status = async (key: string) => (await statuses(data, code))[key]
  return { data, code, say, status }
}

const surely = (text: string, seen: number[][]): Reading => ({
  state: 'read',
  text,
  confidence: 0.999,
  seen,
})

test('nothing can be said of a page that has not been scanned', async () => {
  const data = await sampleData()
  const { code } = await print(data)
  await assert.rejects(
    saveCorrections(data, code, 1, { corrections: { division: '4' } }),
    /page 1 of paper .*-001 has not been scanned/,
  )
})

test('what the instructor says is graded in place of the reading, until it is taken back', async () => {
  const { data, code, say, status } = await scannedPaper()
  await setReadings(data, code, { division: surely('4', [chances([4, 1])]) })
  await say({ division: '7' })
  assert.equal(await status('division'), 'wrong')
  await say({ division: null })
  assert.equal(await status('division'), 'correct')
})

test('a name and answers are saved together, and spaces around them are dropped', async () => {
  const { data, code, say } = await scannedPaper()
  await say({ division: ' 4 ', keyword: '0', 'while-zero': '0' }, ' Ada Example ')
  assert.deepEqual(await statuses(data, code), {
    'loop-count': 'blank',
    'loop-last': 'blank',
    division: 'correct',
    keyword: 'wrong',
    'while-zero': 'correct',
  })
  const [, row] = await gradesLines(data, code)
  assert.equal(row, `${code}-001,Ada Example,3,10,0,,0,0,2,0,1`)
})

test('a page scanned again is read anew, and what the instructor said of it stands', async () => {
  const { data, code, say, status } = await scannedPaper()
  await say({ division: '4' })
  await setReadings(data, code, { 'loop-last': surely('8', [chances([8, 1])]) })
  await readPrinted(data, code, 'again.pdf')
  assert.equal(await status('division'), 'correct')
  // The reading written in above gives way to the unmarked page's.
  assert.equal(await status('loop-last'), 'blank')
  await say({ division: null })
  assert.equal(await status('division'), 'blank')
})

test('what is said is graded as said, whatever the reader saw', async () => {
  const { data, code, say } = await scannedPaper()
  await setReadings(data, code, {
    'loop-count': surely('8', [chances([3, 0.002])]),
    'loop-last': surely('8', [chances([8, 1])]),
  })
  const before = await statuses(data, code)
  assert.deepEqual([before['loop-count'], before['loop-last']], ['check', 'correct'])
  // Spaces alone say that nothing is written.
  await say({ 'loop-count': '8', 'loop-last': '  ', keyword: '0', 'while-zero': '1' })
  assert.deepEqual(await statuses(data, code), {
    'loop-count': 'wrong',
    'loop-last': 'blank',
    division: 'blank',
    keyword: 'wrong',
    'while-zero': 'wrong',
  })
})

test('the history keeps every reading, and everything the instructor said', async () => {
  const { data, code, say } = await scannedPaper()
  await say({ division: '7' })
  await say({ division: null })
  await readPrinted(data, code, 'again.pdf')
  await say({ division: ' 4 ' }, ' Ada Example ')
  await say({ division: null })
  const history = await historyOf(data, code)
  const said = history.filter(line => line.event === 'correction' && line.key === 'division')
  assert.deepEqual(
    said.map(line => line.text),
    ['7', null, '4', null],
  )
  assert.equal(history.filter(line => line.event === 'page-read').length, 4)
  const names = history.filter(line => line.event === 'name')
  assert.deepEqual(
    names.map(line => line.name),
    ['Ada Example'],
  )
  assert.ok(history.every(line => !Number.isNaN(Date.parse(line.at))))
})

test('a number is graded by what it begins with, as Praxis grades one', async () => {
  const { say, status } = await scannedPaper()
  for (const [said, graded] of [
    ['+4', 'correct'],
    ['4e0', 'correct'],
    ['4.', 'correct'],
    ['04', 'correct'],
    ['4cm', 'correct'],
    // An empty cell between digits is said as a space.
    ['4 1', 'correct'],
    ['1 4', 'wrong'],
    ['four', 'wrong'],
    ['-', 'wrong'],
  ] as const) {
    await say({ division: said })
    assert.equal(await status('division'), graded, said)
  }
})

test('what cannot be written there is refused, and so is what the paper does not have', async () => {
  const { data, code, say } = await scannedPaper()
  await saveCorrections(data, code, 1, { name: 'Ada Example' })
  await assert.rejects(say({ division: 'fourteen' }), /say what is written/)
  await assert.rejects(say({ keyword: '3' }), /say what is written/)
  await assert.rejects(say({ nothing: '1' }), /has no question nothing/)
  await assert.rejects(say({}, 'x'.repeat(201)), /at most 200 characters/)
  await assert.rejects(saveCorrections(data, code, 2, { name: 'Nobody' }), /has no paper 2/)
  assert.equal((await loadResults(data, code)).papers['1']!.name, 'Ada Example')
})

const NUMBERS = ['', '5', '-5', '0.5', '.5', '-.5', '5.', '-5.', '+5', '1e3', '.12345', '123456']
const WORDS = ['four', '5x', '-', '1,2', '1 2', '1  2 3']

test('whatever fits the cells can be written in them', () => {
  const numeric = { kind: 'numeric' } as PaperQuestion
  for (const text of [...NUMBERS, ...WORDS]) assert.equal(canBeWritten(numeric, text), true, text)
  for (const text of ['0.12345', '1234567', 'fourteen', '1 2 3 4']) {
    assert.equal(canBeWritten(numeric, text), false, text)
  }
})

test('any of the printed boxes can be ticked, said in order and once each', () => {
  const options = Array.from({ length: 11 }, (_unused, index) => `Option ${index}`)
  const eleven = { kind: 'multiple-choice', options } as PaperQuestion
  for (const text of ['0', '10', '0,10', '2,5,7']) {
    assert.equal(canBeWritten(eleven, text), true, text)
  }
  for (const text of ['11', '-1', 'a', '5,2', '3,3', '0,11', '1,', '00', '01', '0,01']) {
    assert.equal(canBeWritten(eleven, text), false, text)
  }
  const trueFalse = { kind: 'true-false' } as PaperQuestion
  for (const text of ['0', '1', '0,1']) assert.equal(canBeWritten(trueFalse, text), true, text)
  assert.equal(canBeWritten(trueFalse, '2'), false)
})
