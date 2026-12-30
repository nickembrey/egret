import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { RosterForScreen } from '../../src/names/roster'
import type { CourseForScreen } from '../../src/web/answers/course'
import type { NamesReport } from '../../src/web/answers/scans'
import { openScannedPapers, showPrinting } from '../support/printing-screen'
import { print } from '../support/printings'
import { readPrinted } from '../support/scans'
import { openEgret } from '../support/server'

const STUDENTS = 'Lovelace, Ada\nGrace Hopper\n'

/** Two scanned papers and a list of students, with a reader that reads the same name in every name
 * box. */
async function openPapersToName(t: TestContext) {
  const opened = await openScannedPapers(t, async () => async () => 'Ada  Lovelace')
  await writeFile(join(opened.data, 'roster.txt'), STUDENTS)
  return opened
}

test('names are read when asked, and only on the papers of the printing named', async t => {
  const { egret, data, code, shown } = await openPapersToName(t)
  const other = await print(data)
  await readPrinted(data, other.code)
  const { fingerprint } = await shown()
  const report = await egret.post<NamesReport & { read: number }>('api/names', {
    printings: [code],
    fingerprint,
  })
  assert.equal(report.read, 2)
  assert.deepEqual(report.lines, [
    'names: 2 read, as suggestions; a paper has a name once you set it',
  ])
  // The screen that asked is given its printing as it now is.
  assert.equal(report.view.fingerprint, (await shown()).fingerprint)
  assert.equal(report.view.papers[0]!.nameRead, 'Ada  Lovelace')
  assert.equal((await showPrinting(egret, other.code)).names.waiting, 1)
})

test('a name read is a suggestion, and the paper has none until one is set', async t => {
  const { egret, code, shown, say } = await openPapersToName(t)
  await egret.post('api/names', { printings: [code] })
  const { names, papers } = await shown()
  assert.deepEqual(names.names['1'], { text: 'Ada  Lovelace', match: 'Lovelace, Ada' })
  assert.equal(names.waiting, 0)
  assert.deepEqual([papers[0]!.name, papers[0]!.nameRead], ['', 'Ada  Lovelace'])

  await say(1, { name: 'Lovelace, Ada' })
  const named = await shown()
  // What was read can still be seen, and only the paper without a name has a suggestion.
  assert.deepEqual(
    [named.papers[0]!.name, named.papers[0]!.nameRead],
    ['Lovelace, Ada', 'Ada  Lovelace'],
  )
  assert.deepEqual(Object.keys(named.names.names), ['2'])
})

test('a request to read names is refused when it names no printing, or an older fingerprint of one', async t => {
  const { egret, code } = await openPapersToName(t)
  for (const wrong of [
    { printings: ['ZZZZ'] },
    { printings: code },
    { printings: [] },
    { printings: [code], more: 1 },
    {},
  ]) {
    assert.equal((await egret.refusal('api/names', wrong)).status, 400, JSON.stringify(wrong))
  }
  const older = { printings: [code], fingerprint: 'another' }
  assert.equal((await egret.refusal('api/names', older)).status, 409)
})

test('the list of students is given whole, and the course says how many it has', async t => {
  const { data, get } = await openEgret(t)
  await writeFile(join(data, 'roster.txt'), STUDENTS)
  const { students } = await get<RosterForScreen>('api/students')
  assert.deepEqual(students, ['Lovelace, Ada', 'Grace Hopper'])
  assert.equal((await get<CourseForScreen>('api/course')).students, 2)
})

test('a screen that read the list of students before it changed cannot save it', async t => {
  const { data, get, post, refusal } = await openEgret(t)
  await writeFile(join(data, 'roster.txt'), STUDENTS)
  const older = await get<RosterForScreen>('api/students')
  const students = [...older.students, 'Alan Turing']
  const newer = await post<RosterForScreen>('api/students', {
    fingerprint: older.fingerprint,
    students,
  })
  assert.equal(
    (await refusal('api/students', { fingerprint: older.fingerprint, students: [] })).status,
    409,
  )
  assert.equal((await refusal('api/students', { fingerprint: newer.fingerprint })).status, 400)
  assert.deepEqual((await get<RosterForScreen>('api/students')).students, students)
})
