/** The example's papers: printed, filled in by a handwriting font, and read as scans are. */
import { type Canvas, createCanvas, type SKRSContext2D } from '@napi-rs/canvas'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { saveCorrections } from '../src/grades/corrections'
import { type PaperGrade, gradePrinting } from '../src/grades/grade-paper'
import { type Box, PAGE } from '../src/paper/measurements'
import { createPrinting } from '../src/printing/create'
import { type ScanPage, scanPages } from '../src/scan/open-scan'
import { readScan } from '../src/scan/read-scan'
import { PRINTING_FILES, printingPath } from '../src/storage/paths'

/** What the handwriting font is registered as. */
export const HANDWRITING = 'Hand'

interface Person {
  name: string
  /** Whether the instructor has set the paper's name. */
  typed: boolean
  /** An answer written against the edges of its boxes, which the reader leaves for the instructor
   * to check. */
  crowded?: string
  /** What the person got wrong or left out; every other answer is the right one. A list is of the
   * boxes ticked. */
  wrote: Record<string, string | number[]>
}

const PEOPLE: Person[] = [
  { name: 'Wren Abbott', typed: true, wrote: {} },
  {
    name: 'Tomas Lindqvist',
    typed: true,
    crowded: 'loop-count',
    wrote: { 'loop-last': '15', keyword: [0] },
  },
  {
    name: 'Priya Raman',
    typed: true,
    crowded: 'loop-last',
    wrote: { division: '', 'while-zero': [0, 1] },
  },
  { name: 'Joel Castellan', typed: false, wrote: { 'loop-count': '7', keyword: [] } },
  { name: 'Mina Okafor', typed: true, wrote: { division: '6' } },
  { name: 'Sol Hartwell', typed: true, crowded: 'division', wrote: {} },
  { name: 'Anya Petrov', typed: false, wrote: { 'while-zero': [1] } },
  { name: 'Dev Marlowe', typed: true, wrote: { 'loop-last': '', 'loop-count': '3' } },
]

/** A page of somebody's paper, in the order the papers are printed. */
interface Sheet {
  /** The paper's number. */
  paper: number
  page: number
  boxes: Box[]
}

export async function makeScannedPapers(data: string, title: string): Promise<void> {
  const { code } = await createPrinting(data, {
    title,
    parts: [{ quiz: 'sample-quiz' }],
    copies: PEOPLE.length,
    duplex: false,
  })
  const { printing, papers } = await gradePrinting(data, code)
  const sheets = printing.papers.flatMap(({ number, layout }) =>
    Array.from({ length: layout.pages }, (_unused, index) => ({
      paper: number,
      page: index + 1,
      boxes: layout.boxes.filter(box => box.page === index + 1),
    })),
  )
  const printed = await readFile(join(data, ...printingPath(code, PRINTING_FILES.papers)))
  for await (const scan of scanPages(printed)) {
    const sheet = sheets.shift()!
    const index = sheet.paper - 1
    await readFilledIn(data, sheet, fillIn(scan, sheet, PEOPLE[index]!, papers[index]!))
  }
  for (const [index, { name, typed }] of PEOPLE.entries()) {
    if (typed) await saveCorrections(data, code, index + 1, { name })
  }
}

async function readFilledIn(data: string, { paper, page }: Sheet, filledIn: Canvas) {
  const file = `sample-${paper}-page-${page}.png`
  const [read] = await readScan(data, filledIn.toBuffer('image/png'), file)
  if (read!.error) throw new Error(read!.error)
}

/** The page as the person handed it in. */
function fillIn(scan: ScanPage, { boxes }: Sheet, person: Person, paper: PaperGrade): Canvas {
  const { canvas, pen } = penOn(scan)
  for (const box of boxes) {
    if (box.kind === 'name') {
      write(pen, person.name, box, { size: 26 })
      continue
    }
    const answer = paper.answers.find(({ key }) => key === box.key)
    if (!answer) throw new Error(`the sample has a box for ${box.key} and no such answer`)
    const wrote = person.wrote[box.key]
    if (box.kind === 'numeric') {
      const digit = String(wrote ?? answer.expected)[box.option!] ?? ''
      const isCrowded = person.crowded === box.key
      write(pen, digit, box, isCrowded ? { size: 34, across: 3 } : { size: 26, across: -2 })
    } else {
      const ticked = (wrote as number[] | undefined) ?? [answer.expectedBox]
      if (ticked.includes(box.option!)) cross(pen, box)
    }
  }
  return canvas
}

/** The page to write on, in points, with a blue pen. */
function penOn({ rgba, gray }: ScanPage): { canvas: Canvas; pen: SKRSContext2D } {
  const canvas = createCanvas(gray.width, gray.height)
  const pen = canvas.getContext('2d')
  const picture = pen.createImageData(gray.width, gray.height)
  picture.data.set(rgba)
  pen.putImageData(picture, 0, 0)
  const scale = gray.width / PAGE.width
  pen.scale(scale, scale)
  pen.fillStyle = '#23304f'
  pen.strokeStyle = '#23304f'
  pen.lineWidth = 1.6
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  return { canvas, pen }
}

/** Writes in the middle of a box, or `across` points to the right of it. */
function write(
  pen: SKRSContext2D,
  text: string,
  { rect: [left, top, width, height] }: Box,
  { size, across = 0 }: { size: number; across?: number },
): void {
  pen.font = `${size}px ${HANDWRITING}`
  pen.fillText(text, left + width / 2 + across, top + height / 2)
}

function cross(pen: SKRSContext2D, { rect: [left, top, width, height] }: Box): void {
  pen.beginPath()
  pen.moveTo(left + 2, top + 2)
  pen.lineTo(left + width - 2, top + height - 1)
  pen.moveTo(left + width - 1, top + 2)
  pen.lineTo(left + 2, top + height - 2)
  pen.stroke()
}
