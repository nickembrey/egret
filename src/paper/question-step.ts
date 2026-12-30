/** Draws a question, with the boxes its answer is written in. */
import { CELLS } from '../quiz/notation'
import { pointsOf } from '../quiz/quiz'
import { requireAnswerFits } from './answer-fits'
import type { PaperBlock } from './content'
import { type Doc, drawBox, drawText } from './drawing'
import { CELL_GAP, CELL_SIZE, LEFT, type Rect, TEXT_WIDTH } from './measurements'
import type { RecordBox, Step } from './steps'

type QuestionBlock = Extract<PaperBlock, { kind: 'question' }>

export function questionStep(block: QuestionBlock): Step {
  const { question } = block
  if (block.formula) {
    throw new Error(`question ${question.id} has a formula, which Egret cannot print`)
  }
  const points = pointsOf(question)
  const worth = `  (${points} ${points === 1 ? 'point' : 'points'})`
  const prompt = [...block.prompt, { text: worth, italic: true }]
  const drawAnswer = question.kind === 'numeric' ? drawCells : drawChoices
  return {
    before: 9,
    draw: (doc, y, record) =>
      drawAnswer(doc, drawText(doc, prompt, LEFT, y, TEXT_WIDTH) + 5, block, record),
  }
}

/** A tick box for each choice, with its words beside it. */
function drawChoices(
  doc: Doc,
  top: number,
  { key, options }: QuestionBlock,
  record?: RecordBox,
): number {
  let y = top
  for (const [index, option] of options.entries()) {
    const rect: Rect = [LEFT + 4, y + 1, 12, 12]
    drawBox(doc, rect)
    record?.({ key, kind: 'choice', rect, option: index })
    y = Math.max(drawText(doc, option, LEFT + 26, y + 0.5, TEXT_WIDTH - 26), y + 14) + 5
  }
  return y
}

/** Every number gets the same row of cells, so their count says nothing about the answer. */
function drawCells(
  doc: Doc,
  y: number,
  { key, question }: QuestionBlock,
  record?: RecordBox,
): number {
  const [width, height] = CELL_SIZE
  const row = CELLS * (width + CELL_GAP)
  requireAnswerFits(question)
  drawText(doc, [{ text: 'Answer' }], LEFT, y + 12, 50, 9.5, '#333')
  for (let cell = 0; cell < CELLS; cell++) {
    const rect: Rect = [LEFT + 52 + cell * (width + CELL_GAP), y, width, height]
    drawBox(doc, rect)
    record?.({ key, kind: 'numeric', rect, option: cell })
  }
  const note = [{ text: 'one character to a box', italic: true }]
  drawText(doc, note, LEFT + 60 + row, y + 12, 150, 8.5, '#555')
  return y + height + 3
}
