import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { pagesOf, printingFolder, sampleData } from './support'
import { createPrinting } from '../src/printing/create'
import { readRow } from '../src/scan/cells'
import { locatePage } from '../src/scan/find-page'
import { inkLevel } from '../src/scan/ink'
import { readTickBoxes } from '../src/scan/tick-boxes'

// These tests read Egret's own printed papers. How well handwriting is read was checked by hand and
// measured on public handwriting collections (src/scan/digit-networks.ts), not with a simulated pen
// here.

test('each printed page is found again by its code and corner marks, and its boxes are where they were printed', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const pages = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  assert.deepEqual(
    pages.map(page => {
      const found = locatePage(page)
      return [found.printing, found.paper, found.page, found.marksFound]
    }),
    [
      [printing.code, 1, 1, 4],
      [printing.code, 1, 2, 4],
      [printing.code, 2, 1, 4],
      [printing.code, 2, 2, 4],
    ],
  )
  // On an unmarked page every number is blank and every tick box unmarked.
  for (const [index, page] of pages.entries()) {
    const paper = printing.papers[index >> 1]!
    const located = locatePage(page)
    const level = inkLevel(page.gray)
    const number = (index % 2) + 1
    const boxes = paper.layout.boxes.filter(box => box.page === number && box.kind !== 'name')
    for (const key of new Set(boxes.map(box => box.key))) {
      const group = boxes.filter(box => box.key === key)
      const reading =
        group[0]!.kind === 'numeric'
          ? readRow(
              page.gray,
              located.project,
              group.map(box => box.rect),
              level,
            )
          : readTickBoxes(
              page.gray,
              located.project,
              group.map(box => box.rect),
              level,
            )
      assert.equal(
        reading.state,
        'blank',
        `${key} on paper ${paper.number}: ${JSON.stringify(reading)}`,
      )
    }
  }
})

test('boxes filled in are read as ticked: one as the answer, two as both, and a faint smudge beside a tick as unclear', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const boxes = printing.papers[0]!.layout.boxes.filter(box => box.key === 'keyword')
  const [, page] = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  // The printed page with the middle of some boxes filled in: a plain block of ink or of light
  // grey, no handwriting.
  const filled = async (fills: Array<[number, string]>) => {
    const { width, height } = page!.gray
    const sheet = createCanvas(width, height)
    const pen = sheet.getContext('2d')
    const pixels = pen.createImageData(width, height)
    const k = width / 612
    pixels.data.set(page!.rgba)
    pen.putImageData(pixels, 0, 0)
    for (const [box, shade] of fills) {
      const [x, y, w, h] = boxes[box]!.rect
      pen.fillStyle = shade
      pen.fillRect((x + 3) * k, (y + 3) * k, (w - 6) * k, (h - 6) * k)
    }
    const [scan] = await pagesOf(sheet.toBuffer('image/png'))
    const located = locatePage(scan!)
    return readTickBoxes(
      scan!.gray,
      located.project,
      boxes.map(box => box.rect),
      inkLevel(scan!.gray),
    )
  }
  assert.deepEqual(await filled([[1, '#000']]), { state: 'read', text: '1', confidence: 1 })
  assert.deepEqual(
    await filled([
      [0, '#000'],
      [2, '#000'],
    ]),
    { state: 'read', text: '0,2', confidence: 1 },
  )
  assert.deepEqual(
    await filled([
      [1, '#000'],
      [2, '#d8d8d8'],
    ]),
    { state: 'unclear', text: '1', confidence: 0.5 },
  )
})

test('a page that is not an Egret paper is refused with the reason', async () => {
  const [blank] = await pagesOf(
    Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
    ),
  )
  assert.throws(() => locatePage(blank!), /no page code found/)
})
