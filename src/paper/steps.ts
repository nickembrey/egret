/** Each block of a paper as steps, each drawn whole on one page. */
import { CELLS } from '../quiz/notation'
import { pointsOf } from '../quiz/quiz'
import { requireAnswerFits } from './answer-fits'
import { drawBox, type Doc, drawText } from './drawing'
import { requirePrintable } from './fonts'
import {
  TEXT_SIZE,
  type Box,
  CELL_SIZE,
  CELL_GAP,
  CODE_SIZE,
  CODE_LINE_HEIGHT,
  LEFT,
  type Rect,
  RIGHT,
  TEXT_WIDTH,
} from './measurements'
import type { PaperContent } from './render'

type Draw = (doc: Doc, y: number, record?: (box: Omit<Box, 'page'>) => void) => number

/** One drawing step and the space to leave above it. Steps never split across pages. */
interface Step {
  before: number
  draw: Draw
  keepWithNext?: boolean
  opensSection?: boolean
}

export function steps(block: PaperContent['blocks'][number]): Step[] {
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
          draw: (doc, y) => drawText(doc, runs, LEFT, y, TEXT_WIDTH, size),
        },
      ]
    }
    case 'paragraph':
      return [{ before: 7, draw: (doc, y) => drawText(doc, block.inlines, LEFT, y, TEXT_WIDTH) }]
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
          doc.font('mono').fontSize(CODE_SIZE)
          // A line that ran on into the next would read as two lines of the program.
          if (doc.widthOfString(line) > TEXT_WIDTH - 16) {
            throw new Error(
              `a line of a listing is too long to print on one line: "${line.trim().slice(0, 40)}..."`,
            )
          }
          const height = Math.max(
            CODE_LINE_HEIGHT,
            doc.heightOfString(line || ' ', { width: TEXT_WIDTH - 16 }),
          )
          doc
            .rect(LEFT, y, TEXT_WIDTH, height + (index === lines.length - 1 ? 3 : 0))
            .fill('#f1f1f1')
          doc.fillColor('#000').text(line || ' ', LEFT + 8, y + 1.5, { width: TEXT_WIDTH - 16 })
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
          drawText(
            doc,
            [{ text: block.ordered ? `${block.start + index}.` : '•' }],
            LEFT + 6,
            y,
            22,
          )
          return drawText(doc, item, LEFT + 24, y, TEXT_WIDTH - 24)
        },
      }))
    case 'table': {
      const columns = Math.max(...block.rows.map(row => row.length))
      const cell = TEXT_WIDTH / columns
      return block.rows.map((row, index): Step => ({
        before: index ? 0 : 8,
        draw: (doc, y) => {
          const bottoms = row.map((runs, column) =>
            drawText(
              doc,
              index ? runs : runs.map(run => ({ ...run, bold: true })),
              LEFT + column * cell + 5,
              y + 4,
              cell - 10,
              TEXT_SIZE - 0.5,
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
      const worth = pointsOf(question)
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
            let y = drawText(doc, prompt, LEFT, top, TEXT_WIDTH) + 5
            if (question.kind === 'multiple-choice' || question.kind === 'true-false') {
              block.options.forEach((option, index) => {
                const rect: Rect = [LEFT + 4, y + 1, 12, 12]
                drawBox(doc, rect)
                record?.({ key, kind: 'choice', rect, option: index })
                y = Math.max(drawText(doc, option, LEFT + 26, y + 0.5, TEXT_WIDTH - 26), y + 14) + 5
              })
              return y
            }
            // Every number gets the same row of cells, so their count says nothing about the
            // answer.
            requireAnswerFits(question)
            drawText(doc, [{ text: 'Answer' }], LEFT, y + 12, 50, 9.5, '#333')
            for (let cell = 0; cell < CELLS; cell++) {
              const rect: Rect = [
                LEFT + 52 + cell * (CELL_SIZE[0] + CELL_GAP),
                y,
                CELL_SIZE[0],
                CELL_SIZE[1],
              ]
              drawBox(doc, rect)
              record?.({ key, kind: 'numeric', rect, option: cell })
            }
            drawText(
              doc,
              [{ text: 'one character to a box', italic: true }],
              LEFT + 60 + CELLS * (CELL_SIZE[0] + CELL_GAP),
              y + 12,
              150,
              8.5,
              '#555',
            )
            return y + CELL_SIZE[1] + 3
          },
        },
      ]
    }
  }
}
