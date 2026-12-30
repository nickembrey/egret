/** Begins a PDF, and draws text and boxes in it. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import type { Inline } from '../quiz/inlines'
import { fontFolder, fontOf, FONT_FILES, requirePrintable } from './fonts'
import { PAGE, type Rect, TEXT_SIZE } from './measurements'

export type Doc = InstanceType<typeof PDFDocument>

export function newDocument(height: number): Doc {
  // Egret names the font of all it writes, so the document starts with none.
  const doc = new PDFDocument({
    size: [PAGE.width, height],
    margin: 0,
    font: null as never,
    autoFirstPage: false,
    bufferPages: true,
    info: { Title: 'Egret papers', Producer: 'Egret' },
  })
  for (const [name, file] of Object.entries(FONT_FILES)) {
    doc.registerFont(name, readFileSync(join(fontFolder, file)))
  }
  return doc
}

/** Writes runs of mixed style as one wrapped paragraph and returns the y below it. */
export function drawText(
  doc: Doc,
  runs: Inline[],
  x: number,
  y: number,
  width: number,
  size = TEXT_SIZE,
  color = '#000',
): number {
  const parts = runs.filter(run => run.text.length)
  if (!parts.length) return y
  doc.fillColor(color)
  parts.forEach((run, index) => {
    // A tab outside a listing is a space, as it is on a Praxis page.
    const text = run.text.replaceAll('\t', ' ')
    requirePrintable(text, fontOf(run))
    doc.font(fontOf(run)).fontSize(run.code ? size * 0.95 : size)
    const options = { width, lineGap: size * 0.22, continued: index < parts.length - 1 }
    if (index === 0) doc.text(text, x, y, options)
    else doc.text(text, options)
  })
  return doc.y
}

export function drawBox(doc: Doc, rect: Rect): void {
  doc
    .lineWidth(1)
    .strokeColor('#000')
    .rect(...rect)
    .stroke()
}
