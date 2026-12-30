import assert from 'node:assert/strict'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { loadImage } from '@napi-rs/canvas'
import { loadResults } from '../../src/grades/results'
import type { Printing } from '../../src/printing/record'
import { sampleData } from '../support/data'
import { historyOf, print, printedPapers, printingFolder } from '../support/printings'
import { readPrinted } from '../support/scans'
import { cropName, NAME_CROP } from '../../src/storage/paths'

/** Two unmarked papers of the sample, of two pages each, scanned as one file. */
async function twoPapersRead() {
  const data = await sampleData()
  const printing = await print(data, { copies: 2 })
  const report = await readPrinted(data, printing.code)
  return { data, printing, code: printing.code, report }
}

const pictureOf = (data: string, { code }: Printing, picture: string) =>
  join(printingFolder(data, code), 'crops', '2', picture)

test('each page of a scan is reported with the paper it is of', async () => {
  const { code, report } = await twoPapersRead()
  assert.deepEqual(report, [
    { page: 1, printing: code, paper: `${code}-001 page 1` },
    { page: 2, printing: code, paper: `${code}-001 page 2` },
    { page: 3, printing: code, paper: `${code}-002 page 1` },
    { page: 4, printing: code, paper: `${code}-002 page 2` },
  ])
})

test('the scan is kept as it was given, with a picture of every box, the name box too', async () => {
  const { data, printing, code } = await twoPapersRead()
  const scans = await readdir(join(data, 'scans'))
  assert.equal(scans.length, 1)
  assert.ok(scans[0]!.endsWith('-papers.pdf'))
  const kept = await readFile(join(data, 'scans', scans[0]!))
  assert.ok(kept.equals(await printedPapers(data, code)))
  for (const picture of [NAME_CROP, cropName('loop-count'), cropName('keyword')]) {
    assert.ok((await stat(pictureOf(data, printing, picture))).size > 100)
  }
})

test("a number's picture takes in the margin around its cells that the reader looks at", async () => {
  const { data, printing } = await twoPapersRead()
  const cells = printing.papers[1]!.layout.boxes.filter(box => box.key === 'loop-count')
  const [left, , , height] = cells[0]!.rect
  const [lastLeft, , lastWidth] = cells.at(-1)!.rect
  const picture = await loadImage(pictureOf(data, printing, cropName('loop-count')))
  // Two points on every side, at three samples a point.
  assert.deepEqual(
    [picture.width, picture.height],
    [Math.round((lastLeft + lastWidth - left + 4) * 3), Math.round((height + 4) * 3)],
  )
})

test('the history and the results say which scan each page was read from, and when', async () => {
  const { data, code } = await twoPapersRead()
  const [scan] = await readdir(join(data, 'scans'))
  const history = await historyOf(data, code)
  assert.deepEqual(
    history.map(line => [line.event, line.paper, line.page, line.scan]),
    [
      ['printed', undefined, undefined, undefined],
      ['page-read', 1, 1, `${scan}#1`],
      ['page-read', 1, 2, `${scan}#2`],
      ['page-read', 2, 1, `${scan}#3`],
      ['page-read', 2, 2, `${scan}#4`],
    ],
  )
  const [front, back] = history.slice(3)
  const { pages } = (await loadResults(data, code)).papers['2']!
  assert.deepEqual(pages, {
    1: { scan: `${scan}#3`, readAt: front!.readAt!, marksFound: 4 },
    2: { scan: `${scan}#4`, readAt: back!.readAt!, marksFound: 4 },
  })
  assert.ok(Math.abs(Date.parse(pages['1']!.readAt) - Date.now()) < 60000)
  // When a page was read is not after its line was written, and differs from page to page.
  const read = history.slice(1)
  assert.ok(read.every(line => line.readAt! <= line.at))
  assert.equal(new Set(read.map(line => line.readAt)).size, 4)
})

test('the history has what was read in each box of a page', async () => {
  const { data, code } = await twoPapersRead()
  const front = (await historyOf(data, code))[3]!
  const states = Object.entries(front.readings!).map(([key, reading]) => [key, reading.state])
  assert.deepEqual(Object.fromEntries(states), {
    'loop-count': 'blank',
    'loop-last': 'blank',
    division: 'blank',
  })
})
