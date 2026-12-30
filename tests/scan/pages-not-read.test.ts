import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import PDFDocument from 'pdfkit'
import { gradePrinting } from '../../src/grades/grade-paper'
import { loadResults } from '../../src/grades/results'
import { readScan } from '../../src/scan/read-scan'
import { sampleData } from '../support/data'
import { print, printedPapers, printingFolder } from '../support/printings'
import { pictureOfPage, readPrinted, sheetWith, strangeSheet } from '../support/scans'

const scansOf = (data: string) => readdir(join(data, 'scans'))

test('the empty back of a sheet is passed over, a speck of dust on it or not', async () => {
  const data = await sampleData()
  const passedOver = [{ page: 1, paper: 'blank page, passed over', blank: true }]
  const back = sheetWith()
  assert.deepEqual(await readScan(data, back.toBuffer('image/png'), 'back.png'), passedOver)
  const dusty = sheetWith({ left: 300, top: 500, width: 2, height: 2 })
  assert.deepEqual(await readScan(data, dusty.toBuffer('image/png'), 'dust.png'), passedOver)
})

test('a back with a faint pencil stroke or one small dark mark is reported as not read', async () => {
  const data = await sampleData()
  const place = { left: 400, top: 600, height: 2 }
  for (const mark of [
    { ...place, width: 40, shade: '#bebebe' },
    { ...place, width: 6 },
  ]) {
    const written = sheetWith(mark).toBuffer('image/png')
    const [page] = await readScan(data, written, 'written.png')
    assert.match(page!.error!, /no page code found/)
  }
})

test('a page that is not read is kept as a picture beside the scan', async () => {
  const data = await sampleData()
  const [page] = await readScan(data, strangeSheet().toBuffer('image/png'), 'stray.png')
  assert.match(page!.error!, /no page code found/)
  const pictures = (await scansOf(data)).filter(name => name.endsWith('-stray.png.unread-1.png'))
  assert.equal(pictures.length, 1)
})

test('two pages of one file that are not read are each kept as a picture', async () => {
  const data = await sampleData()
  const report = await readScan(data, await twoStrangePages(), 'strays.pdf')
  assert.equal(report.length, 2)
  for (const page of report) assert.match(page.error!, /no page code found/)
  const pictures = (await scansOf(data)).filter(name => name.includes('-strays.pdf.unread-'))
  assert.deepEqual(pictures.map(name => name.slice(-12)).sort(), ['unread-1.png', 'unread-2.png'])
})

async function twoStrangePages(): Promise<Buffer> {
  const sheets = new PDFDocument({ size: 'LETTER', autoFirstPage: false })
  const parts: Buffer[] = []
  sheets.on('data', (part: Buffer) => parts.push(part))
  for (let page = 0; page < 2; page++) {
    sheets.addPage()
    for (let top = 100; top < 700; top += 40) sheets.rect(80, top, 400, 6).fill('#000')
  }
  sheets.end()
  await once(sheets, 'end')
  return Buffer.concat(parts)
}

test('nothing kept is written over by a scan of the same name at the same moment', async () => {
  const data = await sampleData()
  const moment = new Date(0)
  const kept = '1970-01-01T00-00-00-000Z-batch.png.unread-1.png'
  const first = strangeSheet().toBuffer('image/png')
  // The second scan's page that is not read would have the first scan's name.
  await readScan(data, first, 'batch.png.unread-1.png', moment)
  await readScan(data, strangeSheet().toBuffer('image/jpeg'), 'batch.png', moment)
  assert.ok((await readFile(join(data, 'scans', kept))).equals(first))
  assert.deepEqual(
    (await scansOf(data)).sort(),
    [
      '1970-01-01T00-00-00-000Z-2-batch.png.unread-1.png',
      '1970-01-01T00-00-00-000Z-batch.png',
      kept,
      `${kept}.unread-1.png`,
    ].sort(),
  )
})

test('a file that is no scan is reported as its first page', async () => {
  const [page] = await readScan(await sampleData(), Buffer.from('not a scan'), 'notes.txt')
  assert.match(page!.error!, /^notes\.txt is not a PDF, PNG or JPEG that can be opened here/)
})

test('a page of a printing that is not in the folder is reported, and changes nothing', async () => {
  const data = await sampleData()
  const here = await print(data)
  const other = await sampleData()
  const { code } = await print(other)
  const report = await readScan(data, await printedPapers(other, code), 'foreign.pdf')
  const why = `the page belongs to printing ${code}, which is not in this data folder`
  assert.deepEqual(
    report.map(page => page.error),
    [why, why],
  )
  assert.deepEqual((await loadResults(data, here.code)).papers, {})
})

test('a page that its printing does not have is reported', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const file = join(printingFolder(data, code), 'printing.json')
  const printing = JSON.parse(await readFile(file, 'utf8')) as {
    papers: Array<{ layout: { pages: number } }>
  }
  const first = printing.papers[0]!
  const errorsOf = async (page: number) => {
    const report = await readScan(data, await pictureOfPage(data, code, page), 'page.png')
    return report.map(read => read.error)
  }
  await writeFile(file, JSON.stringify({ ...printing, papers: [first] }))
  assert.deepEqual(await errorsOf(3), [`printing ${code} has no paper 2 page 1`])
  const shorter = { ...first, layout: { ...first.layout, pages: 1 } }
  await writeFile(file, JSON.stringify({ ...printing, papers: [shorter] }))
  assert.deepEqual(await errorsOf(2), [`printing ${code} has no paper 1 page 2`])
})

test('a page of a PDF that cannot be opened is reported, with a warning for those after it', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const damaged = pointPageAt(await printedPapers(data, code), 2, () => '99 0 R')
  const report = await readScan(data, damaged, 'broken.pdf')
  // The damaged file shows only two of its four pages: the first is read, and the second says what
  // may be missing.
  assert.equal(report.length, 2)
  assert.equal(report[0]!.paper, `${code}-001 page 1`)
  assert.equal(report[1]!.paper, undefined)
  assert.match(
    report[1]!.error!,
    /^the page could not be opened, and pages after it in broken\.pdf may not have been seen; scan them again: /,
  )
  const { papers } = await gradePrinting(data, code)
  assert.deepEqual(
    papers.map(paper => paper.unscanned),
    [[2], [1, 2]],
  )
})

test('a sheet met twice in one file is said', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const twice = pointPageAt(await printedPapers(data, code), 3, pages => pages[0]!)
  const report = await readScan(data, twice, 'twice.pdf')
  assert.deepEqual(
    report.map(page => page.paper),
    [
      `${code}-001 page 1`,
      `${code}-001 page 2`,
      `${code}-001 page 1, a second time in this file: this reading replaces the earlier one`,
      `${code}-002 page 2`,
    ],
  )
})

/** A PDF with one page's place in its list of pages pointed at another object. The file keeps its
 * length, on which the places written in it depend. */
function pointPageAt(pdf: Buffer, page: number, to: (pages: string[]) => string): Buffer {
  const text = pdf.toString('latin1')
  const list = /\/Kids \[([^\]]*)\]/.exec(text)![1]!
  const pages = list.trim().split(/(?<=R)\s+/)
  const was = pages[page - 1]!
  const becomes = to(pages).padStart(was.length, ' ')
  assert.equal(becomes.length, was.length)
  return Buffer.from(text.replace(list, list.replace(was, becomes)), 'latin1')
}

test("a results file that is not Egret's is refused, not taken for an empty one", async () => {
  const data = await sampleData()
  const { code } = await print(data)
  await readPrinted(data, code)
  const other = JSON.stringify({ format: 'something-else', papers: {} })
  await writeFile(join(printingFolder(data, code), 'results.json'), other)
  await assert.rejects(gradePrinting(data, code), /unreadable results file/)
})
