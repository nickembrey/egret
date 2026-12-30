import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGE } from '../../src/paper/measurements'
import { countPdfPages } from '../../src/paper/page-breaks'
import { createPrinting } from '../../src/printing/create'
import { addQuiz, sampleData } from '../support/data'
import { lesson, numeric } from '../support/lessons'
import { printedPapers } from '../support/printings'

/** Three papers of a quiz, for printing on both sides, and how many pages their PDF has. */
async function printTwoSided(data: string, quiz: string) {
  const request = { title: quiz, parts: [{ quiz }], copies: 3, duplex: true }
  const printing = await createPrinting(data, request)
  const pdf = (await printedPapers(data, printing.code)).toString('latin1')
  return { printing, pdfPages: pdf.match(/\/Type \/Page\b/g)?.length }
}

test("the PDF has every paper's pages, and each paper a box for the name and for each answer", async () => {
  const { printing, pdfPages } = await printTwoSided(await sampleData(), 'sample-quiz')
  // A paper of the sample has two pages, so none needs a blank back.
  assert.equal(pdfPages, 6)
  assert.equal(printing.papers.length, 3)
  for (const { layout } of printing.papers) {
    assert.equal(layout.pages, 2)
    assert.deepEqual(
      [...new Set(layout.boxes.map(box => box.key))],
      ['name', 'loop-count', 'loop-last', 'division', 'keyword', 'while-zero'],
    )
  }
})

test('every box lies on a page of its paper, well inside its edges', async () => {
  const { printing } = await printTwoSided(await sampleData(), 'sample-quiz')
  for (const box of printing.papers.flatMap(paper => paper.layout.boxes)) {
    const [x, y, width, height] = box.rect
    assert.ok(box.page >= 1 && box.page <= 2)
    assert.ok(x >= 45 && x + width <= PAGE.width - 45)
    assert.ok(y >= 45 && y + height <= PAGE.height - 45)
  }
})

test('printed on both sides, a paper of one page has a blank back, which the page count takes in', async () => {
  const data = await sampleData()
  await addQuiz(data, 'short', lesson('Short', numeric('n')))
  const { printing, pdfPages } = await printTwoSided(data, 'short')
  assert.deepEqual(
    printing.papers.map(({ layout }) => [layout.pages, countPdfPages(layout, printing.duplex)]),
    [
      [1, 2],
      [1, 2],
      [1, 2],
    ],
  )
  assert.equal(pdfPages, 6)
})
