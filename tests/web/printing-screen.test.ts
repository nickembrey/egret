import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import type { RosterForScreen } from '../../src/names/roster'
import type { Reading } from '../../src/scan/reading'
import type { PrintingForScreen } from '../../src/web/printing-for-screen'
import { setReadings } from '../support/grading'
import { openScannedPapers } from '../support/printing-screen'
import { readPrinted } from '../support/scans'

test('a printing is shown with its papers, the list of students and how far the names are', async t => {
  const { data, code, shown } = await openScannedPapers(t)
  await writeFile(join(data, 'roster.txt'), 'Lovelace, Ada\nGrace Hopper\n')
  const { printing, papers, roster, names, namePicture } = await shown()
  assert.deepEqual(printing, { code, title: 'sample-quiz' })
  assert.equal(papers.length, 2)
  assert.deepEqual(roster, ['Lovelace, Ada', 'Grace Hopper'])
  assert.deepEqual(names, { names: {}, waiting: 2, empty: 0, unscanned: 0 })
  assert.equal(namePicture, 'name.png')
  assert.equal(papers[0]!.nameRead, null)
})

test('an answer is shown with the right one, and its picture by name', async t => {
  const { shown } = await openScannedPapers(t)
  const { papers } = await shown()
  const division = papers[0]!.answers.find(answer => answer.key === 'division')!
  assert.equal(division.status, 'blank')
  assert.equal(division.expected, '4')
  assert.equal(division.picture, 'q-division.png')
  // It has no boxes to tick, nothing was said of it, and nothing was read there.
  assert.equal(division.expectedBox, null)
  assert.equal(division.said, null)
  assert.equal(division.readRight, null)
  for (const { answers } of papers) {
    assert.deepEqual(
      answers.map(answer => answer.picture),
      [
        'q-loop-count.png',
        'q-loop-last.png',
        'q-division.png',
        'q-keyword.png',
        'q-while-zero.png',
      ],
    )
  }
})

test('a question with boxes says which box is right, by its place', async t => {
  const { shown } = await openScannedPapers(t)
  const [, , , keyword, whileZero] = (await shown()).papers[0]!.answers
  assert.deepEqual([keyword!.key, keyword!.expected, keyword!.expectedBox], ['keyword', 'break', 1])
  assert.deepEqual(
    [whileZero!.key, whileZero!.expected, whileZero!.expectedBox],
    ['while-zero', 'True', 0],
  )
})

/** A reading that is not sure enough to be graded by itself. */
const unsurely = (text: string): Reading => ({ state: 'read', text, confidence: 0.5 })

test('whether a reading is right is said of what was read, whatever the instructor says', async t => {
  const { data, code, shown, say } = await openScannedPapers(t)
  const readings = {
    'loop-count': unsurely('999'),
    division: unsurely('4'),
    keyword: unsurely('1'),
    'while-zero': unsurely('1'),
  }
  await setReadings(data, code, readings, 2)
  await say(2, { corrections: { 'loop-count': '3', division: '999' } })
  const { answers } = (await shown()).papers[1]!
  assert.deepEqual(
    answers.map(answer => [answer.key, answer.readRight, answer.status]),
    [
      ['loop-count', false, 'correct'],
      ['loop-last', null, 'blank'],
      ['division', true, 'wrong'],
      ['keyword', true, 'check'],
      ['while-zero', false, 'check'],
    ],
  )
})

// A screen tells by the fingerprint whether the printing is still as it last read it.

test('the fingerprint of a printing stays the same while nothing of it changes', async t => {
  const { shown } = await openScannedPapers(t)
  const { fingerprint } = await shown()
  assert.match(fingerprint, /^[0-9a-f]{64}$/)
  assert.equal((await shown()).fingerprint, fingerprint)
})

test("a student added to the list is shown, and does not change the printing's fingerprint", async t => {
  const { egret, data, shown } = await openScannedPapers(t)
  await writeFile(join(data, 'roster.txt'), 'Lovelace, Ada\nGrace Hopper\n')
  const before = await shown()
  const list = await egret.get<RosterForScreen>('api/students')
  const students = [...list.students, 'Alan Turing']
  await egret.post('api/students', { fingerprint: list.fingerprint, students })
  const after = await shown()
  assert.deepEqual(after.roster, ['Lovelace, Ada', 'Grace Hopper', 'Alan Turing'])
  assert.equal(after.fingerprint, before.fingerprint)
})

/** A printing as shown, without what stands for its scans. */
const withoutScans = (view: PrintingForScreen): unknown =>
  JSON.parse(
    JSON.stringify(view, (key, value: unknown) =>
      ['fingerprint', 'scan', 'nameScan'].includes(key) ? undefined : value,
    ),
  )

test('papers scanned again have another fingerprint, though the same is read of them', async t => {
  // Their pictures are now of another scan than those a screen may still show.
  const { data, code, shown } = await openScannedPapers(t)
  const before = await shown()
  await readPrinted(data, code, 'again.pdf')
  const after = await shown()
  assert.notEqual(after.fingerprint, before.fingerprint)
  assert.notEqual(after.papers[0]!.nameScan, before.papers[0]!.nameScan)
  assert.equal(typeof before.papers[0]!.answers[2]!.scan, 'string')
  assert.notEqual(after.papers[0]!.answers[2]!.scan, before.papers[0]!.answers[2]!.scan)
  assert.deepEqual(withoutScans(after), withoutScans(before))
})
