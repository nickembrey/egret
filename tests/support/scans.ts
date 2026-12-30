/** Scans for a test to read. Egret's own printed papers stand for scans of unmarked ones; no
 * handwriting is drawn by program. */
import { type Canvas, createCanvas } from '@napi-rs/canvas'
import { pngFrom, type ScanPage, scanPages } from '../../src/scan/open-scan'
import { type PageReport, readScan } from '../../src/scan/read-scan'
import { printedPapers } from './printings'

/** The pages of a PDF or the one page of an image, as the scan reader sees them. */
export async function pagesOf(file: Uint8Array): Promise<ScanPage[]> {
  const pages: ScanPage[] = []
  for await (const page of scanPages(file)) pages.push(page)
  return pages
}

/** Reads a printing's papers as they were printed, with nothing written on them. */
export async function readPrinted(
  data: string,
  code: string,
  name = 'papers.pdf',
): Promise<PageReport[]> {
  return readScan(data, await printedPapers(data, code), name)
}

/** One page of a printing's papers, counted from 1 through all of them, as a picture. */
export async function pictureOfPage(data: string, code: string, page: number): Promise<Buffer> {
  return pngFrom((await pagesOf(await printedPapers(data, code))).at(page - 1)!.gray)
}

/** A sheet of paper with nothing on it but the marks given. */
export function sheetWith(...marks: Mark[]): Canvas {
  const sheet = createCanvas(850, 1100)
  const pen = sheet.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, sheet.width, sheet.height)
  for (const { left, top, width, height, shade = '#000' } of marks) {
    pen.fillStyle = shade
    pen.fillRect(left, top, width, height)
  }
  return sheet
}

interface Mark {
  left: number
  top: number
  width: number
  height: number
  shade?: string
}

/** A sheet covered with lines, which is no page of Egret's. */
export const strangeSheet = (): Canvas =>
  sheetWith(
    ...Array.from({ length: 23 }, (_unused, line) => ({
      left: 80,
      top: 100 + 40 * line,
      width: 600,
      height: 6,
    })),
  )
