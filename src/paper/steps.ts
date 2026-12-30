/** Each block of a paper as steps, each drawn whole on one page. */
import type { Block } from '../quiz/blocks'
import type { Inline } from '../quiz/inlines'
import type { PaperBlock } from './content'
import { type Doc, drawText } from './drawing'
import { requirePrintable } from './fonts'
import {
  type Box,
  CODE_LINE_HEIGHT,
  CODE_SIZE,
  LEFT,
  RIGHT,
  TEXT_SIZE,
  TEXT_WIDTH,
} from './measurements'
import type { Measured } from './page-breaks'
import { questionStep } from './question-step'

/** Draws something with its top at `y`, records the boxes in it that are written in, and returns
 * the y below it. */
type Draw = (doc: Doc, y: number, record?: RecordBox) => number

export type RecordBox = (box: Omit<Box, 'page'>) => void

/** One drawing step and the space to leave above it. Steps never split across pages. */
export interface Step extends Omit<Measured, 'height'> {
  draw: Draw
}

type BlockOf<Kind extends Block['kind']> = Extract<Block, { kind: Kind }>

export function stepsOf(block: PaperBlock): Step[] {
  switch (block.kind) {
    case 'refused':
      throw new Error(block.reason)
    case 'heading':
      return [headingStep(block)]
    case 'paragraph':
      return [{ before: 7, draw: (doc, y) => drawText(doc, block.inlines, LEFT, y, TEXT_WIDTH) }]
    case 'code':
      return codeSteps(block)
    case 'rule':
      return [{ before: 9, draw: drawRule }]
    case 'list':
      return listSteps(block)
    case 'table':
      return tableSteps(block)
    case 'question':
      return [questionStep(block)]
  }
}

const inBold = (runs: Inline[]): Inline[] => runs.map(run => ({ ...run, bold: true }))

function headingStep({ depth, inlines }: BlockOf<'heading'>): Step {
  const size = depth <= 2 ? 13 : 11.5
  return {
    before: 12,
    keepWithNext: true,
    opensSection: true,
    draw: (doc, y) => drawText(doc, inBold(inlines), LEFT, y, TEXT_WIDTH, size),
  }
}

/** Each line is a step of its own, so a long listing may continue on the next page. Its first two
 * lines stay with the third, and its last with the one before. Every line is printed, blank ones
 * and their spaces included. */
function codeSteps({ text }: BlockOf<'code'>): Step[] {
  const lines = text.split('\n').map(withTabsAsSpaces)
  return lines.map((line, index): Step => {
    const last = index === lines.length - 1
    return {
      before: index ? 0 : 7,
      keepWithNext: !last && (index < 2 || index === lines.length - 2),
      draw: (doc, y) => drawCodeLine(doc, y, line, last ? 3 : 0),
    }
  })
}

/** A tab in a listing reaches the next multiple of four columns, as an editor shows it. */
function withTabsAsSpaces(line: string): string {
  let out = ''
  for (const character of line) {
    out += character === '\t' ? ' '.repeat(4 - (out.length % 4)) : character
  }
  return out
}

/** `below` is how far the gray behind the line goes on under it. */
function drawCodeLine(doc: Doc, y: number, line: string, below: number): number {
  const width = TEXT_WIDTH - 16
  const shown = line || ' '
  requirePrintable(line, 'mono')
  doc.font('mono').fontSize(CODE_SIZE)
  // A line that ran on into the next would read as two lines of the program.
  if (doc.widthOfString(line) > width) {
    const start = line.trim().slice(0, 40)
    throw new Error(`a line of a listing is too long to print on one line: "${start}..."`)
  }
  const height = Math.max(CODE_LINE_HEIGHT, doc.heightOfString(shown, { width })) + below
  doc.rect(LEFT, y, TEXT_WIDTH, height).fill('#f1f1f1')
  doc.fillColor('#000').text(shown, LEFT + 8, y + 1.5, { width })
  return y + height
}

function drawRule(doc: Doc, y: number): number {
  doc.lineWidth(0.5).strokeColor('#555').moveTo(LEFT, y).lineTo(RIGHT, y).stroke()
  return y + 2
}

const listSteps = ({ ordered, start, items }: BlockOf<'list'>): Step[] =>
  items.map((item, index) => ({
    before: index ? 3 : 7,
    draw: (doc, y) => {
      const mark = ordered ? `${start + index}.` : '•'
      drawText(doc, [{ text: mark }], LEFT + 6, y, 22)
      return drawText(doc, item, LEFT + 24, y, TEXT_WIDTH - 24)
    },
  }))

/** A row is a step, and the first row is the header. */
function tableSteps({ rows }: BlockOf<'table'>): Step[] {
  const width = TEXT_WIDTH / Math.max(...rows.map(row => row.length))
  return rows.map((row, index) => ({
    before: index ? 0 : 8,
    draw: (doc, y) => drawRow(doc, y, index ? row : row.map(inBold), width),
  }))
}

function drawRow(doc: Doc, y: number, row: Inline[][], width: number): number {
  const leftOf = (column: number) => LEFT + column * width
  const bottoms = row.map((runs, column) =>
    drawText(doc, runs, leftOf(column) + 5, y + 4, width - 10, TEXT_SIZE - 0.5),
  )
  const bottom = Math.max(y + 18, ...bottoms) + 3
  doc.lineWidth(0.5).strokeColor('#555')
  for (const column of row.keys()) doc.rect(leftOf(column), y, width, bottom - y).stroke()
  return bottom
}
