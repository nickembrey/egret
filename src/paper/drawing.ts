/** Draws the parts of a page. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import type { Inline } from '../quiz/inlines'
import { fontFolder, fontOf, FONT_FILES, requirePrintable } from './fonts'
import {
  TEXT_SIZE,
  LEFT,
  MARK_SIZE,
  MARKS,
  NAME_BOX,
  PAGE,
  QR,
  type Rect,
  TEXT_WIDTH,
} from './measurements'
import type { PaperContent } from './render'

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

export function drawBox(doc: Doc, rect: Rect) {
  doc
    .lineWidth(1)
    .strokeColor('#000')
    .rect(...rect)
    .stroke()
}

export function drawPageFrame(doc: Doc, paper: PaperContent, page: number, pages: number) {
  requirePrintable(paper.title, 'bold')
  requirePrintable(paper.title, 'body')
  doc.fillColor('#000')
  for (const [x, y] of MARKS) doc.rect(x, y, MARK_SIZE, MARK_SIZE).fill('#000')
  const code = QRCode.create(`${paper.code}:${page}`, { errorCorrectionLevel: 'Q' })
  const count = code.modules.size
  const module = QR.size / (count + 2 * QR.quietModules)
  for (let row = 0; row < count; row++) {
    for (let column = 0; column < count; column++) {
      if (code.modules.data[row * count + column]) {
        doc
          .rect(
            QR.x + (column + QR.quietModules) * module,
            QR.y + (row + QR.quietModules) * module,
            module + 0.05,
            module + 0.05,
          )
          .fill('#000')
      }
    }
  }
  if (doc.font('bold').fontSize(14).widthOfString(paper.title) > 430) {
    throw new Error(`the title "${paper.title}" is too long to print in full at the head of a page`)
  }
  if (page === 1) {
    doc
      .font('bold')
      .fontSize(14)
      .fillColor('#000')
      .text(paper.title, LEFT, 30, { width: 430, height: 18, ellipsis: true })
    drawText(doc, [{ text: 'Name' }], LEFT, NAME_BOX[1] + 11, 40)
    drawBox(doc, NAME_BOX)
    drawText(doc, [{ text: 'Date taken' }], NAME_BOX[0] + NAME_BOX[2] + 14, NAME_BOX[1] + 11, 70)
    doc
      .lineWidth(0.8)
      .moveTo(420, NAME_BOX[1] + NAME_BOX[3] - 4)
      .lineTo(486, NAME_BOX[1] + NAME_BOX[3] - 4)
      .stroke('#000')
  } else {
    doc
      .font('body')
      .fontSize(9)
      .fillColor('#444')
      .text(paper.title, LEFT, 34, { width: 430, height: 12, ellipsis: true })
  }
  doc
    .font('body')
    .fontSize(8.5)
    .fillColor('#222')
    .text(`${paper.label}  ·  page ${page} of ${pages}`, LEFT, 752, {
      width: TEXT_WIDTH,
      align: 'center',
    })
}
