import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { create } from 'fontkit'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { gradeSubmission } from './praxis/lesson.js'
import type { Block, Inline } from './blocks'
import { points, type PaperQuestion } from './quiz'

/** US Letter in PDF points. Everything a scan is read by is placed from these. */
export const PAGE = { width: 612, height: 792 } as const
/** Four solid squares, one per corner, that a scan is straightened by. */
export const MARK_SIZE = 12
export const MARKS: ReadonlyArray<readonly [number, number]> = [
  [27, 27],
  [573, 27],
  [27, 753],
  [573, 753],
]
/** The page's code, top right: which printing, which paper, which page. */
export const QR = { x: 499, y: 27, size: 60, quietModules: 3 } as const
export const NAME_BOX: Rect = [92, 56, 250, 34]

/** Where a page's text lies, in points: between LEFT and RIGHT, down to BOTTOM. */
export const LEFT = 54
export const RIGHT = 558
export const BOTTOM = 730
const WIDTH = RIGHT - LEFT
const TOP = 100
const BODY = 10.5
const CODE = 9
const CODE_LINE = 11.6

/** A number is written one character to a cell, in a row of this many cells whatever the answer. */
export const CELLS = 6

/** Refuses a number question when nothing Praxis grades as right can be
 * written in the cells every number gets. A cell takes a digit, a minus sign
 * or a decimal point, so what is tried, for nought to five decimal places, is
 * the shortest number of that many places at or beside each end of what the
 * tolerance allows, and the answer itself, each with and without the nought
 * before a decimal point. Praxis's own grader says which of them are right. */
export function checkFits(question: PaperQuestion): void {
  if (question.kind !== 'numeric') return
  const { answer, tolerance } = question
  const ways = new Set<string>([String(answer)])
  for (let places = 0; places <= 5; places++) {
    const low = Math.ceil((answer - tolerance) * 10 ** places)
    const high = Math.floor((answer + tolerance) * 10 ** places)
    // The number nearest nought is the shortest to write; the ends' neighbours cover rounding in
    // the arithmetic here.
    for (const step of [
      low <= 0 && high >= 0 ? 0 : low > 0 ? low : high,
      low - 1,
      low,
      low + 1,
      high - 1,
      high,
      high + 1,
    ]) {
      ways.add((step / 10 ** places).toFixed(places))
    }
  }
  const fits = [...ways]
    .flatMap(text => [text, text.replace(/^(-?)0\./, '$1.')])
    .some(
      text =>
        text.length <= CELLS &&
        /^-?\d*\.?\d+$/.test(text) &&
        gradeSubmission([question], { [question.id]: text }).perQuestion[question.id] === true,
    )
  if (!fits) {
    throw new Error(
      `question ${question.id}: the answer ${answer} does not fit the ${CELLS} cells a number is written in`,
    )
  }
}
const CELL = [24, 34] as const
const CELL_GAP = 4

export type Rect = [x: number, y: number, width: number, height: number]
/** Where on a paper something is written by hand. `option` numbers a tick box, or a number's cell
 * from the left. */
export interface Box {
  page: number
  key: string
  kind: 'name' | 'numeric' | 'choice'
  rect: Rect
  option?: number
}
export interface PaperLayout {
  pages: number
  boxes: Box[]
}
/** What the second page of a paper, and each after it, begins with: a block by its place among the
 * paper's, and whether the page takes it up partway through. */
export interface Turn {
  block: number
  within: boolean
}
/** The pages a paper takes in the PDF: its own, and a blank back when it is printed two-sided and
 * has an odd number. */
export const pdfPages = (layout: PaperLayout, duplex: boolean) =>
  layout.pages + (duplex && layout.pages % 2 ? 1 : 0)
export interface PaperContent {
  /** Printed on every page, e.g. K7Q2-017. */
  label: string
  /** The QR text of a page is this plus the page number. */
  code: string
  title: string
  blocks: Array<
    Exclude<Block, { kind: 'question' }> | (Extract<Block, { kind: 'question' }> & { key: string })
  >
}

const resolver = createRequire(import.meta.url)
const fontFolder = join(dirname(resolver.resolve('dejavu-fonts-ttf/package.json')), 'ttf')
const FONTS = {
  body: 'DejaVuSans.ttf',
  bold: 'DejaVuSans-Bold.ttf',
  italic: 'DejaVuSans-Oblique.ttf',
  boldItalic: 'DejaVuSans-BoldOblique.ttf',
  mono: 'DejaVuSansMono.ttf',
  monoBold: 'DejaVuSansMono-Bold.ttf',
} as const
type FontName = keyof typeof FONTS
/** The file of a font papers are set in, for a page that shows a paper as it is printed. Any other
 * name has none. */
export const fontFile = (name: string): string | null =>
  (Object.values(FONTS) as string[]).includes(name) ? join(fontFolder, name) : null
type Doc = InstanceType<typeof PDFDocument>

const coverage = new Map<FontName, { hasGlyphForCodePoint(code: number): boolean }>()
/** A character the font it is drawn in lacks would print as an empty box, so it is refused by name.
 */
const RIGHT_TO_LEFT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u
function requirePrintable(text: string, font: FontName) {
  if (!coverage.has(font)) coverage.set(font, create(readFileSync(join(fontFolder, FONTS[font]))))
  // Text written right to left would print with its words in the wrong order.
  const backwards = RIGHT_TO_LEFT.exec(text)?.[0]
  if (backwards) {
    throw new Error(
      `the quiz text is written right to left ("${backwards}"), which Egret cannot print in order`,
    )
  }
  for (const character of text) {
    const code = character.codePointAt(0)!
    if (code === 10) continue
    if (!coverage.get(font)!.hasGlyphForCodePoint(code)) {
      throw new Error(
        `the quiz text has a character Egret's fonts cannot print: "${character}" (U+${code.toString(16).toUpperCase().padStart(4, '0')})`,
      )
    }
  }
}

function fontOf(run: Inline): FontName {
  if (run.code) return run.bold ? 'monoBold' : 'mono'
  return run.bold ? (run.italic ? 'boldItalic' : 'bold') : run.italic ? 'italic' : 'body'
}

function newDocument(height: number): Doc {
  // Egret names the font of all it writes, so the document starts with none.
  const doc = new PDFDocument({
    size: [PAGE.width, height],
    margin: 0,
    font: null as never,
    autoFirstPage: false,
    bufferPages: true,
    info: { Title: 'Egret papers', Producer: 'Egret' },
  })
  for (const [name, file] of Object.entries(FONTS)) {
    doc.registerFont(name, readFileSync(join(fontFolder, file)))
  }
  return doc
}

/** Writes runs of mixed style as one wrapped paragraph and returns the y below it. */
function write(
  doc: Doc,
  runs: Inline[],
  x: number,
  y: number,
  width: number,
  size = BODY,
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

type Draw = (doc: Doc, y: number, record?: (box: Omit<Box, 'page'>) => void) => number
/** One drawing step and the space to leave above it. Steps never split across pages. */
interface Step {
  before: number
  draw: Draw
  keepWithNext?: boolean
  opensSection?: boolean
}

function boxOutline(doc: Doc, rect: Rect) {
  doc
    .lineWidth(1)
    .strokeColor('#000')
    .rect(...rect)
    .stroke()
}

function steps(block: PaperContent['blocks'][number]): Step[] {
  switch (block.kind) {
    case 'refused':
      throw new Error(block.reason)
    case 'heading': {
      const size = block.depth <= 2 ? 13 : 11.5
      const runs = block.inlines.map(run => ({ ...run, bold: true }))
      return [
        {
          before: 12,
          keepWithNext: true,
          opensSection: true,
          draw: (doc, y) => write(doc, runs, LEFT, y, WIDTH, size),
        },
      ]
    }
    case 'paragraph':
      return [{ before: 7, draw: (doc, y) => write(doc, block.inlines, LEFT, y, WIDTH) }]
    case 'code': {
      // Each line is a step of its own, so a long listing may continue on the next page.
      // A tab in a listing reaches the next multiple of four columns, as an editor shows it.
      // Every line is printed, blank ones and their spaces included.
      const lines = block.text.split('\n').map(line => {
        let out = ''
        for (const character of line) {
          out += character === '\t' ? ' '.repeat(4 - (out.length % 4)) : character
        }
        return out
      })
      return lines.map((line, index): Step => ({
        before: index ? 0 : 7,
        keepWithNext: index < lines.length - 1 && (index < 2 || index === lines.length - 2),
        draw: (doc, y) => {
          requirePrintable(line, 'mono')
          doc.font('mono').fontSize(CODE)
          // A line that ran on into the next would read as two lines of the program.
          if (doc.widthOfString(line) > WIDTH - 16) {
            throw new Error(
              `a line of a listing is too long to print on one line: "${line.trim().slice(0, 40)}..."`,
            )
          }
          const height = Math.max(CODE_LINE, doc.heightOfString(line || ' ', { width: WIDTH - 16 }))
          doc.rect(LEFT, y, WIDTH, height + (index === lines.length - 1 ? 3 : 0)).fill('#f1f1f1')
          doc.fillColor('#000').text(line || ' ', LEFT + 8, y + 1.5, { width: WIDTH - 16 })
          return y + height + (index === lines.length - 1 ? 3 : 0)
        },
      }))
    }
    case 'rule':
      return [
        {
          before: 9,
          draw: (doc, y) => {
            doc.lineWidth(0.5).strokeColor('#555').moveTo(LEFT, y).lineTo(RIGHT, y).stroke()
            return y + 2
          },
        },
      ]
    case 'list':
      return block.items.map((item, index): Step => ({
        before: index ? 3 : 7,
        draw: (doc, y) => {
          write(doc, [{ text: block.ordered ? `${block.start + index}.` : '•' }], LEFT + 6, y, 22)
          return write(doc, item, LEFT + 24, y, WIDTH - 24)
        },
      }))
    case 'table': {
      const columns = Math.max(...block.rows.map(row => row.length))
      const cell = WIDTH / columns
      return block.rows.map((row, index): Step => ({
        before: index ? 0 : 8,
        draw: (doc, y) => {
          const bottoms = row.map((runs, column) =>
            write(
              doc,
              index ? runs : runs.map(run => ({ ...run, bold: true })),
              LEFT + column * cell + 5,
              y + 4,
              cell - 10,
              BODY - 0.5,
            ),
          )
          const bottom = Math.max(y + 18, ...bottoms) + 3
          doc.lineWidth(0.5).strokeColor('#555')
          for (let column = 0; column < columns; column++) {
            doc.rect(LEFT + column * cell, y, cell, bottom - y).stroke()
          }
          return bottom
        },
      }))
    }
    case 'question': {
      const { question, key } = block
      const worth = points(question)
      if (block.formula) {
        throw new Error(`question ${question.id} has a formula, which Egret cannot print`)
      }
      const prompt = [
        ...block.prompt,
        { text: `  (${worth} ${worth === 1 ? 'point' : 'points'})`, italic: true },
      ]
      return [
        {
          before: 9,
          draw: (doc, top, record) => {
            let y = write(doc, prompt, LEFT, top, WIDTH) + 5
            if (question.kind === 'multiple-choice' || question.kind === 'true-false') {
              block.options.forEach((option, index) => {
                const rect: Rect = [LEFT + 4, y + 1, 12, 12]
                boxOutline(doc, rect)
                record?.({ key, kind: 'choice', rect, option: index })
                y = Math.max(write(doc, option, LEFT + 26, y + 0.5, WIDTH - 26), y + 14) + 5
              })
              return y
            }
            // Every number gets the same row of cells, so their count says nothing about the
            // answer.
            checkFits(question)
            write(doc, [{ text: 'Answer' }], LEFT, y + 12, 50, 9.5, '#333')
            for (let cell = 0; cell < CELLS; cell++) {
              const rect: Rect = [LEFT + 52 + cell * (CELL[0] + CELL_GAP), y, CELL[0], CELL[1]]
              boxOutline(doc, rect)
              record?.({ key, kind: 'numeric', rect, option: cell })
            }
            write(
              doc,
              [{ text: 'one character to a box', italic: true }],
              LEFT + 60 + CELLS * (CELL[0] + CELL_GAP),
              y + 12,
              150,
              8.5,
              '#555',
            )
            return y + CELL[1] + 3
          },
        },
      ]
    }
  }
}

function pageFurniture(doc: Doc, paper: PaperContent, page: number, pages: number) {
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
    write(doc, [{ text: 'Name' }], LEFT, NAME_BOX[1] + 11, 40)
    boxOutline(doc, NAME_BOX)
    write(doc, [{ text: 'Date taken' }], NAME_BOX[0] + NAME_BOX[2] + 14, NAME_BOX[1] + 11, 70)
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
      width: WIDTH,
      align: 'center',
    })
}

/** Lays out every paper, each starting on a new sheet, and returns the PDF with the place of every
 * answer box and what each paper's pages begin with. With `duplex`, a paper with an odd number of
 * pages gets a blank last page so the next paper starts on a fresh sheet. */
export async function renderPapers(
  papers: PaperContent[],
  options: { duplex?: boolean } = {},
): Promise<{ pdf: Buffer; layouts: PaperLayout[]; turns: Turn[][] }> {
  const doc = newDocument(PAGE.height)
  const scratch = newDocument(30_000)
  scratch.addPage()
  const chunks: Buffer[] = []
  doc.on('data', chunk => chunks.push(chunk as Buffer))
  const finished = new Promise<void>((resolve, reject) => {
    doc.on('end', resolve)
    doc.on('error', reject)
  })
  const layouts: PaperLayout[] = []
  const turns: Turn[][] = []
  let firstPage = 0
  for (const paper of papers) {
    const layout: PaperLayout = {
      pages: 1,
      boxes: [{ page: 1, key: 'name', kind: 'name', rect: NAME_BOX }],
    }
    const all = paper.blocks.flatMap((block, place) =>
      steps(block).map((step, nth) => ({ ...step, block: place, within: nth > 0 })),
    )
    const turned: Turn[] = []
    const heights = all.map(step => step.draw(scratch, 0) - 0)
    doc.addPage()
    let y = TOP
    all.forEach((step, index) => {
      // What a step needs below it on its page: itself, and what it keeps with it (a heading the
      // start of what follows, the first lines of a listing the rest of its start). A section that
      // fits on one page is never split.
      const keeps = (at: number) => {
        let chain = heights[at]!
        for (let next = at; all[next]?.keepWithNext && next + 1 < all.length; next++) {
          chain += all[next + 1]!.before + heights[next + 1]!
        }
        if (!all[at]!.opensSection) return chain
        let whole = heights[at]!
        for (let next = at + 1; next < all.length && !all[next]!.opensSection; next++) {
          whole += all[next]!.before + heights[next]!
        }
        return whole <= BOTTOM - TOP ? Math.max(chain, whole) : chain
      }
      // Headings one straight after another go together with what the last of them keeps. Whether
      // they need a new page is decided once, at the first of them; one that follows a heading
      // never starts a page of its own.
      let needed = 0
      let last = index
      while (all[last]!.opensSection && all[last + 1]?.opensSection) {
        needed += heights[last]! + all[last + 1]!.before
        last++
      }
      needed += keeps(last)
      if (step.opensSection && all[index - 1]?.opensSection) needed = 0
      const before = y === TOP ? 0 : step.before
      if (y + before + needed > BOTTOM && y > TOP) {
        doc.addPage()
        layout.pages++
        y = TOP
        turned.push({ block: step.block, within: step.within })
      } else {
        y += before
      }
      if (heights[index]! > BOTTOM - TOP) {
        throw new Error(`${paper.title}: one question or table is taller than a page`)
      }
      y = step.draw(doc, y, box => layout.boxes.push({ ...box, page: layout.pages }))
    })
    for (let page = 1; page <= layout.pages; page++) {
      doc.switchToPage(firstPage + page - 1)
      pageFurniture(doc, paper, page, layout.pages)
    }
    firstPage += layout.pages
    if (pdfPages(layout, options.duplex === true) > layout.pages) {
      doc.addPage()
      firstPage++
    }
    layouts.push(layout)
    turns.push(turned)
  }
  doc.end()
  await finished
  return { pdf: Buffer.concat(chunks), layouts, turns }
}
