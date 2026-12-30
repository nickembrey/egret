/** What is read in the boxes of a page. The pages are Egret's own printed papers. How well
 * handwriting is read was checked by hand and measured on public handwriting collections
 * (src/scan/digit-networks.ts), not with a simulated pen here. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { type Box, PAGE, type Rect } from '../../src/paper/measurements'
import { readRow } from '../../src/scan/cells'
import { locatePage } from '../../src/scan/find-page'
import { inkLevel } from '../../src/scan/ink'
import type { ScanPage } from '../../src/scan/open-scan'
import type { Reading } from '../../src/scan/reading'
import { readTickBoxes } from '../../src/scan/tick-boxes'
import { sampleData } from '../support/data'
import { print, printedPapers } from '../support/printings'
import { pagesOf } from '../support/scans'

/** Papers of the sample, each of two pages, and every page as a scan of it unmarked. */
async function unmarkedPapers(copies: number) {
  const data = await sampleData()
  const { code, papers } = await print(data, { copies })
  return { papers, pages: await pagesOf(await printedPapers(data, code)) }
}

/** What is read in the boxes of one answer. */
function readBoxes(page: ScanPage, boxes: Box[]): Reading {
  const read = boxes[0]!.kind === 'numeric' ? readRow : readTickBoxes
  const places = boxes.map(box => box.rect)
  return read(page.gray, locatePage(page).project, places, inkLevel(page.gray))
}

test('every answer of an unmarked paper is read as blank', async () => {
  const { papers, pages } = await unmarkedPapers(2)
  for (const { number, layout } of papers) {
    const read = ['loop-count', 'loop-last', 'division', 'keyword', 'while-zero'].map(key => {
      const boxes = layout.boxes.filter(box => box.key === key)
      const page = pages[2 * (number - 1) + boxes[0]!.page - 1]!
      return [key, readBoxes(page, boxes).state]
    })
    assert.deepEqual(read, [
      ['loop-count', 'blank'],
      ['loop-last', 'blank'],
      ['division', 'blank'],
      ['keyword', 'blank'],
      ['while-zero', 'blank'],
    ])
  }
})

const INK = '#000'
const SMUDGE = '#d8d8d8'

/** What is read of the question with three choices when the middle of some of its boxes is filled,
 * each with a shade: a plain block, no handwriting. */
async function readFilled(shades: Record<number, string>): Promise<Reading> {
  const { papers, pages } = await unmarkedPapers(1)
  const boxes = papers[0]!.layout.boxes.filter(box => box.key === 'keyword')
  const fills = Object.entries(shades).map(
    ([choice, shade]) => [boxes[Number(choice)]!.rect, shade] as const,
  )
  const [page] = await pagesOf(withFills(pages[1]!, fills))
  return readBoxes(page!, boxes)
}

/** A picture of a page with blocks of colour in these boxes, three points in from their sides. */
function withFills({ gray, rgba }: ScanPage, fills: Array<readonly [Rect, string]>): Buffer {
  const sheet = createCanvas(gray.width, gray.height)
  const pen = sheet.getContext('2d')
  const pixels = pen.createImageData(gray.width, gray.height)
  pixels.data.set(rgba)
  pen.putImageData(pixels, 0, 0)
  const scale = gray.width / PAGE.width
  for (const [[x, y, width, height], shade] of fills) {
    pen.fillStyle = shade
    pen.fillRect((x + 3) * scale, (y + 3) * scale, (width - 6) * scale, (height - 6) * scale)
  }
  return sheet.toBuffer('image/png')
}

test('one filled box is the answer, and two are read as both', async () => {
  assert.deepEqual(await readFilled({ 1: INK }), { state: 'read', text: '1', confidence: 1 })
  assert.deepEqual(await readFilled({ 0: INK, 2: INK }), {
    state: 'read',
    text: '0,2',
    confidence: 1,
  })
})

test('a faint smudge in a box beside a filled one makes the answer unclear', async () => {
  assert.deepEqual(await readFilled({ 1: INK, 2: SMUDGE }), {
    state: 'unclear',
    text: '1',
    confidence: 0.5,
  })
})
