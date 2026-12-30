import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { CourseForScreen } from '../../src/web/answers/course'
import type { PrintingProgress } from '../../src/web/printing-for-screen'
import { addQuiz, emptyFolder } from '../support/data'
import { print, printedPapers, printingFolder } from '../support/printings'
import { readPrinted } from '../support/scans'
import { openEgret } from '../support/server'

// An instructor may keep a quiz or a printing in another place, with a link to it in the data
// folder. Reading goes where a link leads, and writing never does.

const HOW_MANY = ':::numeric{id="n" prompt="How many?" answer="1"}\n:::\n'

test('a quiz folder that is a link is listed and printed', async t => {
  const { data, get, post } = await openEgret(t)
  const elsewhere = await emptyFolder()
  await mkdir(join(elsewhere, 'shared-quiz'))
  await writeFile(join(elsewhere, 'shared-quiz', 'lesson.md'), HOW_MANY)
  await symlink(join(elsewhere, 'shared-quiz'), join(data, 'quizzes', 'linked'))
  const { quizzes } = await get<CourseForScreen>('api/course')
  assert.deepEqual(
    quizzes.map(quiz => [quiz.slug, quiz.error]),
    [
      ['linked', undefined],
      ['sample-quiz', undefined],
    ],
  )
  const asked = { quiz: 'linked', copies: 1 }
  const { code, papers } = await post<{ code: string; papers: number }>('api/print', asked)
  assert.equal(papers, 1)
  assert.deepEqual(await readdir(elsewhere), ['shared-quiz'])
  // The printing has its own copy of the quiz, not the link.
  const copy = join(printingFolder(data, code), 'sources', 'linked', 'lesson.md')
  assert.equal(await readFile(copy, 'utf8'), HOW_MANY)
})

/** Egret with a printing, scanned once, that is kept in another place, its results in yet another,
 * with links to both. */
async function openLinkedPrinting(t: TestContext) {
  const egret = await openEgret(t)
  await addQuiz(egret.data, 'one-question', HOW_MANY)
  const { code } = await print(egret.data, { quiz: 'one-question' })
  await readPrinted(egret.data, code)
  const elsewhere = await emptyFolder()
  const archived = join(elsewhere, 'archived')
  await rename(printingFolder(egret.data, code), archived)
  await symlink(archived, printingFolder(egret.data, code))
  await rename(join(archived, 'results.json'), join(elsewhere, 'results-kept.json'))
  await symlink(join(elsewhere, 'results-kept.json'), join(archived, 'results.json'))
  return { egret, code, archived }
}

test('a printing that is a link is listed, and its papers and grades are given', async t => {
  const { egret, code } = await openLinkedPrinting(t)
  const listed = await egret.get<PrintingProgress[]>('api/printings')
  assert.deepEqual(
    listed.map(printing => [printing.code, printing.error, printing.papers, printing.scanned]),
    [[code, undefined, 1, 1]],
  )
  const grades = await fetch(egret.link(`api/printings/${code}/grades.csv`))
  assert.equal(grades.status, 200)
  assert.equal((await grades.text()).split('\n')[1], `${code}-001,,0,1,0,,0`)
  const papers = await fetch(egret.link(`files/printings/${code}/papers.pdf`))
  assert.equal(papers.status, 200)
})

test('a scan is not recorded through a link, and nothing is made where the link leads', async t => {
  const { egret, code, archived } = await openLinkedPrinting(t)
  const before = (await readdir(archived)).sort()
  const papers = await printedPapers(egret.data, code)
  const { error } = await egret.refusal('api/scans?name=two.pdf', papers)
  assert.match(error, /is a link to a place outside the data folder/)
  assert.deepEqual((await readdir(archived)).sort(), before)
  assert.deepEqual(await readdir(join(archived, 'crops')), ['1'])
})
