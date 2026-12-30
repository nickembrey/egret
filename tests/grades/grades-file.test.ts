import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { saveCorrections } from '../../src/grades/corrections'
import { cropName, NAME_CROP } from '../../src/grades/results'
import { readScan } from '../../src/scan/read-scan'
import { addQuiz, sampleData } from '../support/data'
import { gradeOf, gradesLines, statuses } from '../support/grading'
import { lesson, trueFalse } from '../support/lessons'
import { print, printingFolder } from '../support/printings'
import { pictureOfPage, readPrinted } from '../support/scans'

const PAPER_COLUMNS = 'paper,name,earned,possible,not yet graded,pages not scanned'

test('the grades file has a row for each paper once it is scanned', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const columns = `${PAPER_COLUMNS},q.loop-count,q.loop-last,q.division,q.keyword,q.while-zero`
  assert.deepEqual(await gradesLines(data, code), [columns, ''])
  await readPrinted(data, code)
  assert.deepEqual(await gradesLines(data, code), [
    columns,
    `${code}-001,,0,10,0,,0,0,0,0,0`,
    `${code}-002,,0,10,0,,0,0,0,0,0`,
    '',
  ])
})

test('a name with a comma, a quote or a line break is quoted, and tenths are added exactly', async () => {
  const data = await sampleData()
  const tenths = [1, 2, 3].map(n => trueFalse(`t${n}`, { points: `0.${n}` }))
  await addQuiz(data, 'tenths', lesson('Tenths', ...tenths))
  const { code } = await print(data, { quiz: 'tenths', copies: 4 })
  await readPrinted(data, code)
  const names = ['Lovelace, Ada', 'Ada "the Countess"', 'Ada\rLovelace', 'Ada\nLovelace']
  for (const [index, name] of names.entries()) {
    const corrections = { t1: '0', t2: '0', t3: '0' }
    await saveCorrections(data, code, index + 1, { name, corrections })
  }
  const grades = '0.6,0.6,0,,0.1,0.2,0.3'
  assert.equal(
    (await gradesLines(data, code)).join('\n'),
    [
      `${PAPER_COLUMNS},q.t1,q.t2,q.t3`,
      `${code}-001,"Lovelace, Ada",${grades}`,
      `${code}-002,"Ada ""the Countess""",${grades}`,
      `${code}-003,"Ada\rLovelace",${grades}`,
      `${code}-004,"Ada\nLovelace",${grades}`,
      '',
    ].join('\n'),
  )
})

test('a paper whose answers are all graded has its total, and its row the pages not scanned', async () => {
  const data = await sampleData()
  const paragraphs = Array.from(
    { length: 60 },
    (_unused, index) =>
      `Paragraph ${index + 1} of the instructions, which run on long enough to fill the first page of the paper.`,
  )
  await addQuiz(data, 'long', lesson('Long', ...paragraphs, trueFalse('last')))
  const { code, papers } = await print(data, { quiz: 'long' })
  const { pages, boxes } = papers[0]!.layout
  assert.ok(pages > 1)
  const answerBoxes = boxes.filter(box => box.kind !== 'name')
  assert.deepEqual(
    answerBoxes.map(box => box.page),
    [pages, pages],
  )
  await readScan(data, await pictureOfPage(data, code, pages), 'last.png')
  await saveCorrections(data, code, 1, { corrections: { last: '0' } })
  const missing = Array.from({ length: pages - 1 }, (_unused, index) => index + 1)
  const { earned, open, unscanned } = await gradeOf(data, code)
  assert.deepEqual([earned, open, unscanned], [1, 0, missing])
  assert.equal((await gradesLines(data, code))[1], `${code}-001,,1,1,0,${missing.join(' ')},1`)
  await readPrinted(data, code, 'both.pdf')
  assert.equal((await gradesLines(data, code))[1], `${code}-001,,1,1,0,,1`)
})

/** A scanned paper with questions called as the paper's own columns are, and two whose names differ
 * only in capitals. False is the right answer to the last. */
async function paperOfLikeNames() {
  const data = await sampleData()
  const questions = ['name', 'Q1', 'q1'].map(id => trueFalse(id))
  const last = trueFalse('paper', { prompt: 'This statement is false.', answer: 'false' })
  await addQuiz(data, 'ids', lesson('Ids', ...questions, last))
  const { code } = await print(data, { quiz: 'ids' })
  await readPrinted(data, code)
  return { data, code }
}

test('questions called name, or differing only in capitals, are graded apart', async () => {
  const { data, code } = await paperOfLikeNames()
  const blank = { name: 'blank', Q1: 'blank', q1: 'blank', paper: 'blank' }
  assert.deepEqual(await statuses(data, code), blank)
  // Both boxes ticked is said as it is, and is no answer, where False alone would be right.
  const corrections = { name: '0', Q1: '1', paper: '0,1' }
  await saveCorrections(data, code, 1, { name: 'Ada', corrections })
  const graded = { name: 'correct', Q1: 'wrong', q1: 'blank', paper: 'wrong' }
  assert.deepEqual(await statuses(data, code), graded)
  await saveCorrections(data, code, 1, { corrections: { paper: '1' } })
  assert.equal((await statuses(data, code)).paper, 'correct')
  const { answers } = await gradeOf(data, code)
  assert.deepEqual(
    answers.map(answer => answer.expected),
    ['True', 'True', 'True', 'False'],
  )
  // In the grades file a question's column cannot be taken for the paper's own.
  assert.deepEqual(await gradesLines(data, code), [
    `${PAPER_COLUMNS},q.name,q.Q1,q.q1,q.paper`,
    `${code}-001,Ada,2,4,0,,1,0,0,1`,
    '',
  ])
})

test('questions called name, or differing only in capitals, have pictures of their own', async () => {
  const { data, code } = await paperOfLikeNames()
  const pictures = [NAME_CROP, ...['Q1', 'q1', 'name', 'paper'].map(cropName)]
  const kept = await readdir(join(printingFolder(data, code), 'crops', '1'))
  assert.deepEqual(kept.sort(), pictures.sort())
  // On some computers names that differ only in capitals are one file.
  const names = [NAME_CROP, ...['Q1', 'q1', 'name', 'a/b', 'a~2f~b'].map(cropName)]
  assert.equal(new Set(names.map(name => name.toLowerCase())).size, 6)
})
