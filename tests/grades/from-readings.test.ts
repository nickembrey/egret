import assert from 'node:assert/strict'
import test from 'node:test'
import { couldBeRight } from '../../src/grades/grade-answer'
import { MATCH, SURE } from '../../src/grades/sureness'
import type { Reading } from '../../src/scan/reading'
import { sampleData } from '../support/data'
import { chances, gradeOf, gradesLines, setReadings, statuses } from '../support/grading'
import { print } from '../support/printings'
import { pictureOfPage, readPrinted } from '../support/scans'
import { readScan } from '../../src/scan/read-scan'

// Grading is tested on readings written into the results by hand.

/** A scanned paper whose right answers are 3, 8 and 4, the second choice and True. */
async function scannedPaper() {
  const data = await sampleData()
  // Limit 9, step 4 and dividend 21.
  const { code } = await print(data, { draws: [0, 2, 4] })
  await readPrinted(data, code)
  return { data, code }
}

const read = (text: string, confidence: number, seen?: number[][]): Reading => ({
  state: 'read',
  text,
  confidence,
  seen,
})

test('nothing is graded before it is scanned, and an unmarked paper is all blank', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const all = (status: string) => ({
    'loop-count': status,
    'loop-last': status,
    division: status,
    keyword: status,
    'while-zero': status,
  })
  assert.deepEqual(await statuses(data, code), all('missing'))
  await readPrinted(data, code)
  for (const paper of [1, 2]) {
    assert.deepEqual(await statuses(data, code, paper), all('blank'))
    const { scanned, earned, possible, open } = await gradeOf(data, code, paper)
    assert.deepEqual([scanned, earned, possible, open], [true, 0, 10, 0])
  }
})

test('a wrong reading that may be the right answer misread waits for the instructor', async () => {
  const { data, code } = await scannedPaper()
  await setReadings(data, code, {
    // A sure 8, but one network gives the right answer, 3, two chances in a thousand.
    'loop-count': read('8', 0.999, [chances([3, 0.002])]),
    // A sure 3, and no network gives the right answer, 8, even one chance in ten thousand.
    'loop-last': read('3', 0.999, [chances([8, 0.00001])]),
    // Two digits where the right answer has one cannot be it misread digit for digit.
    division: read('12', 0.999, [chances([4, 0.5]), chances([4, 0.5])]),
    keyword: read('1', 1),
    'while-zero': { state: 'unclear', text: '0,1', confidence: 0.5 },
  })
  assert.deepEqual(await statuses(data, code), {
    'loop-count': 'check',
    'loop-last': 'wrong',
    division: 'wrong',
    keyword: 'correct',
    'while-zero': 'check',
  })
  const { earned, possible, open } = await gradeOf(data, code)
  assert.deepEqual([earned, possible, open], [1, 10, 2])
  // While a reading is still to check the paper has no total, only the answers already graded.
  assert.equal((await gradesLines(data, code))[1], `${code}-001,,,10,2,,,0,0,1,`)
})

test('a reading that is the right answer is trusted at less confidence than another', async () => {
  const { data, code } = await scannedPaper()
  assert.ok(MATCH < SURE)
  const between = (MATCH + SURE) / 2
  const none = chances()
  await setReadings(data, code, {
    'loop-count': read('3', between, [none]),
    'loop-last': read('8', MATCH - 0.01, [none]),
    division: read('7', between, [none]),
  })
  const status = await statuses(data, code)
  assert.equal(status['loop-count'], 'correct')
  assert.equal(status['loop-last'], 'check')
  assert.equal(status.division, 'check')
})

test('more than one box clearly ticked is wrong, with nobody asked to look', async () => {
  const { data, code } = await scannedPaper()
  await setReadings(data, code, { keyword: read('0,1', 1), 'while-zero': read('0,1', 1) })
  const { keyword, 'while-zero': whileZero } = await statuses(data, code)
  assert.deepEqual([keyword, whileZero], ['wrong', 'wrong'])
})

test("a paper with one page scanned has no total, and its other page's answers no grade", async () => {
  const data = await sampleData()
  const { code } = await print(data)
  assert.deepEqual(await readScan(data, await pictureOfPage(data, code, 1), 'front.png'), [
    { page: 1, printing: code, paper: `${code}-001 page 1` },
  ])
  assert.deepEqual(await statuses(data, code), {
    'loop-count': 'blank',
    'loop-last': 'blank',
    division: 'blank',
    keyword: 'missing',
    'while-zero': 'missing',
  })
  const { scanned, open, unscanned } = await gradeOf(data, code)
  assert.deepEqual([scanned, open, unscanned], [true, 2, [2]])
  // The row says which page is missing.
  assert.equal((await gradesLines(data, code))[1], `${code}-001,,,10,2,2,0,0,0,,`)
})

test('a number may be a right answer misread within a tolerance or behind a leading zero', () => {
  const misread = (text: string, seen: number[][], isRight: (text: string) => boolean) =>
    couldBeRight(read(text, 0.995, seen), isRight)
  const nearTwelve = (text: string) => Math.abs(Number(text) - 12) <= 1
  const three = (text: string) => Number(text) === 3
  // Read as 14, with a 3 seen in the second digit: 13 would be right.
  assert.equal(misread('14', [chances([1, 1]), chances([3, 0.4])], nearTwelve), true)
  // Read as 08, with a 3 seen in the second digit: 03 would be right. A 5 there would not.
  assert.equal(misread('08', [chances([0, 1]), chances([3, 0.4])], three), true)
  assert.equal(misread('08', [chances([0, 1]), chances([5, 0.4])], three), false)
  // With nothing known of what the networks saw, nothing else is thought of.
  assert.equal(
    couldBeRight(read('14', 0.995), () => true),
    false,
  )
})

test('every number that the networks may have seen is tried', () => {
  // Six digits with five candidates each are 15,625 numbers, and none is the answer -1.
  const five = chances([0, 0.1], [1, 0.1], [2, 0.1], [3, 0.1], [4, 0.1])
  let tried = 0
  const isRight = (text: string) => {
    tried++
    return Number(text) === -1
  }
  const seen = Array.from({ length: 6 }, () => five)
  assert.equal(couldBeRight(read('000000', 0.995, seen), isRight), false)
  assert.equal(tried, 15625)
})
