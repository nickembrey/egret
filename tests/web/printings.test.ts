import assert from 'node:assert/strict'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import type { CourseForScreen } from '../../src/web/answers/course'
import type { PrintingProgress } from '../../src/web/printing-for-screen'
import { print, printedPapers } from '../support/printings'
import { pictureOfPage, readPrinted } from '../support/scans'
import { openEgret, sendScan } from '../support/server'

test('every quiz is listed, and one that cannot be read with the reason', async t => {
  const { data, get } = await openEgret(t)
  await mkdir(join(data, 'quizzes', 'empty'))
  const course = await get<CourseForScreen>('api/course')
  assert.equal(course.data, data)
  assert.deepEqual(
    course.quizzes.map(quiz => [quiz.slug, quiz.title, quiz.error]),
    [
      ['empty', 'empty', 'empty: the quiz folder has no lesson.md'],
      ['sample-quiz', 'sample-quiz', undefined],
    ],
  )
})

test('a printing that cannot be read is listed with the reason, and one being made is not listed', async t => {
  const { data, get } = await openEgret(t)
  await mkdir(join(data, 'printings', 'BRKN'), { recursive: true })
  await writeFile(join(data, 'printings', 'BRKN', 'printing.json'), '{"format":"something else"}')
  // The record is written last, so a folder without one is still being made, or never was.
  await mkdir(join(data, 'printings', 'MADE'))
  const [broken, ...others] = await get<PrintingProgress[]>('api/printings')
  assert.equal(broken!.code, 'BRKN')
  assert.match(broken!.error!, /unreadable printing record/)
  assert.deepEqual(others, [])
})

test('papers are made, given to print, and listed under the title of their quiz', async t => {
  const { data, get, post, link } = await openEgret(t)
  const asked = { quiz: 'sample-quiz', copies: 2, duplex: false }
  const { code, papers } = await post<{ code: string; papers: number }>('api/print', asked)
  assert.equal(papers, 2)
  const file = await fetch(link(`files/printings/${code}/papers.pdf`))
  assert.equal(file.headers.get('content-type'), 'application/pdf')
  assert.equal(file.headers.get('x-frame-options'), 'DENY')
  assert.equal(file.headers.get('cross-origin-resource-policy'), 'same-origin')
  assert.ok((await printedPapers(data, code)).equals(Buffer.from(await file.arrayBuffer())))
  const [listed] = await get<PrintingProgress[]>('api/printings')
  assert.deepEqual([listed!.code, listed!.title, listed!.papers], [code, 'sample-quiz', 2])
})

test('the list says how many papers are scanned, and how many of those lack a page', async t => {
  const egret = await openEgret(t)
  const { data, get } = egret
  const whole = await print(data, { copies: 2 })
  await readPrinted(data, whole.code)
  const half = await print(data)
  await sendScan(egret, 'front.png', await pictureOfPage(data, half.code, 1))
  const listed = await get<PrintingProgress[]>('api/printings')
  const progressOf = (code: string) => {
    const { papers, scanned, partly, open } = listed.find(printing => printing.code === code)!
    return { papers, scanned, partly, open }
  }
  assert.deepEqual(progressOf(whole.code), { papers: 2, scanned: 2, partly: 0, open: 0 })
  assert.deepEqual(progressOf(half.code), { papers: 1, scanned: 1, partly: 1, open: 0 })
})

test('the grades are given as a file for a spreadsheet', async t => {
  const { data, link, refusal } = await openEgret(t)
  const { code } = await print(data)
  await readPrinted(data, code)
  const grades = await fetch(link(`api/printings/${code}/grades.csv`))
  assert.equal(grades.headers.get('content-type'), 'text/csv; charset=utf-8')
  assert.equal(grades.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(grades.headers.get('cache-control'), 'no-store')
  const [, row] = (await grades.text()).split('\n')
  assert.equal(row, `${code}-001,,0,10,0,,0,0,0,0,0`)
  assert.equal((await refusal('api/printings/ZZZZ/grades.csv')).status, 404)
})

test('a request to print that says too little or too much is refused, and no printing is left', async t => {
  const { data, refusal } = await openEgret(t)
  for (const [asked, reason] of [
    [{ quiz: '../x', copies: 1 }, /name the quiz to print by its folder/],
    [{ copies: 1 }, /name the quiz/],
    [{ quiz: 'sample-quiz', copies: 0 }, /between 1 and 500/],
    [{ quiz: 'sample-quiz', copies: true }, /how many papers/],
    [{ quiz: 'sample-quiz', copies: 1, title: 'Another title' }, /name the quiz/],
    [{ quiz: 'sample-quiz', copies: 1, parts: [] }, /name the quiz/],
  ] as const) {
    const { status, error } = await refusal('api/print', asked)
    assert.equal(status, 400, error)
    assert.match(error, reason)
  }
  assert.deepEqual(await readdir(data), ['quizzes'])
})

test('a quiz that is not there cannot be printed', async t => {
  const { refusal } = await openEgret(t)
  assert.deepEqual(await refusal('api/print', { quiz: 'no-such-quiz', copies: 1 }), {
    status: 404,
    error: 'there is no quiz no-such-quiz in the data folder',
  })
})

test('a request to print larger than any can be is refused unread', async t => {
  const { refusal } = await openEgret(t)
  const { status } = await refusal('api/print', { quiz: 'x'.repeat(6_000_000), copies: 1 })
  assert.equal(status, 413)
})
