/** What stands on a page around its text: the corner marks, the code, the head and the foot. */
import QRCode from 'qrcode'
import type { PaperContent } from './content'
import { type Doc, drawBox, drawText } from './drawing'
import { requirePrintable } from './fonts'
import { LEFT, CORNER_MARK_SIZE, CORNER_MARKS, NAME_BOX, QR, TEXT_WIDTH } from './measurements'

/** The room for a title beside the page's code. */
const TITLE_WIDTH = 430

export function drawPageFrame(doc: Doc, paper: PaperContent, page: number, pages: number): void {
  requirePrintable(paper.title, 'bold')
  requirePrintable(paper.title, 'body')
  drawMarks(doc)
  drawCode(doc, `${paper.code}:${page}`)
  if (doc.font('bold').fontSize(14).widthOfString(paper.title) > TITLE_WIDTH) {
    throw new Error(`the title "${paper.title}" is too long to print in full at the head of a page`)
  }
  if (page === 1) drawFirstHead(doc, paper.title)
  else drawLaterHead(doc, paper.title)
  doc
    .font('body')
    .fontSize(8.5)
    .fillColor('#222')
    .text(`${paper.label}  ·  page ${page} of ${pages}`, LEFT, 752, {
      width: TEXT_WIDTH,
      align: 'center',
    })
}

function drawMarks(doc: Doc): void {
  doc.fillColor('#000')
  for (const [x, y] of CORNER_MARKS) doc.rect(x, y, CORNER_MARK_SIZE, CORNER_MARK_SIZE).fill('#000')
}

/** Each module is drawn a little too wide, so that no white line shows between two of them. */
function drawCode(doc: Doc, text: string): void {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'Q' })
  const width = QR.size / (modules.size + 2 * QR.quietModules)
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (!modules.data[row * modules.size + column]) continue
      const x = QR.x + (column + QR.quietModules) * width
      const y = QR.y + (row + QR.quietModules) * width
      doc.rect(x, y, width + 0.05, width + 0.05).fill('#000')
    }
  }
}

/** The title, and where the name and the date are written. */
function drawFirstHead(doc: Doc, title: string): void {
  const [left, top, width, height] = NAME_BOX
  doc
    .font('bold')
    .fontSize(14)
    .fillColor('#000')
    .text(title, LEFT, 30, { width: TITLE_WIDTH, height: 18, ellipsis: true })
  drawText(doc, [{ text: 'Name' }], LEFT, top + 11, 40)
  drawBox(doc, NAME_BOX)
  drawText(doc, [{ text: 'Date taken' }], left + width + 14, top + 11, 70)
  doc
    .lineWidth(0.8)
    .moveTo(420, top + height - 4)
    .lineTo(486, top + height - 4)
    .stroke('#000')
}

function drawLaterHead(doc: Doc, title: string): void {
  doc
    .font('body')
    .fontSize(9)
    .fillColor('#444')
    .text(title, LEFT, 34, { width: TITLE_WIDTH, height: 12, ellipsis: true })
}
