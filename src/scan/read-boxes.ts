/** Reads the answer boxes of a page, and cuts a picture of each for the instructor. */
import { BOTTOM, type Box, LEFT, type Rect, RIGHT } from '../paper/measurements'
import { readRow, ROW_MARGIN } from './cells'
import { inkLevel } from './ink'
import type { Gray } from './pixels'
import { cutPicture, type Projection } from './projection'
import type { Reading } from './reading'
import { readTickBoxes } from './tick-boxes'

/** How many samples a point a picture is cut at. */
export const NAME_SCALE = 3
const CHOICES_SCALE = 2
const NUMBER_SCALE = 3

interface ReadAnswer {
  key: string
  reading: Reading
  picture: Gray
}

/** Reads each answer whose boxes are among `boxes`, those of one page. The name box is kept apart
 * from the questions, whatever a question is called. */
export function readAnswers(page: Gray, project: Projection, boxes: Box[]): ReadAnswer[] {
  const level = inkLevel(page)
  const answerBoxes = boxes.filter(box => box.kind !== 'name')
  const keys = new Set(answerBoxes.map(box => box.key))
  return [...keys].map(key => {
    const own = answerBoxes.filter(box => box.key === key)
    const rects = own.map(box => box.rect)
    const isChoice = own[0]!.kind === 'choice'
    const read = isChoice ? readTickBoxes : readRow
    const picture = isChoice
      ? cutPicture(page, project, aroundChoices(rects, answerBoxes), CHOICES_SCALE)
      : cutPicture(page, project, aroundRow(rects), NUMBER_SCALE)
    return { key, picture, reading: read(page, project, rects, level) }
  })
}

/** The choices printed beside the boxes, across the page's text and down to the next answer box on
 * the page, or the end of its text, so a long choice or one that runs on to another line is in it
 * whole. */
function aroundChoices(rects: Rect[], answerBoxes: Box[]): Rect {
  const top = rects[0]![1] - 4
  const [, lastTop, , lastHeight] = rects.at(-1)!
  const end = lastTop + lastHeight
  const below = answerBoxes.map(box => box.rect[1]).filter(other => other > end)
  const bottom = below.length ? Math.max(end + 4, Math.min(...below) - 2) : BOTTOM + 4
  return [LEFT - 4, top, RIGHT - LEFT + 8, bottom - top]
}

/** A row of cells with the margin around it that the reader looks at too, so a mark that makes the
 * number wait is in the picture. */
function aroundRow(rects: Rect[]): Rect {
  const [left, top, , height] = rects[0]!
  const [lastLeft, , lastWidth] = rects.at(-1)!
  return [
    left - ROW_MARGIN,
    top - ROW_MARGIN,
    lastLeft + lastWidth - left + 2 * ROW_MARGIN,
    height + 2 * ROW_MARGIN,
  ]
}
