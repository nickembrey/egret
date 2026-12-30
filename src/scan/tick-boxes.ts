/** Reads which of the boxes beside the choices are ticked. */
import type { Rect } from '../paper/measurements'
import { traceLevel } from './ink'
import { findMarks, longestSide, type Mark } from './marks'
import type { Gray } from './pixels'
import { cutPicture, type Projection, scanPixel } from './projection'
import { type Reading, UNSURE } from './reading'

/** A box is looked at with this many samples a point. */
const SCALE = 4

/** Half a point, in samples. A smaller mark is a speck. */
const LEAST_MARK = 2

/** A box with ink on more than this share of it is ticked. */
const TICKED = 0.06

/** Reads a question's tick boxes on a scanned page. One ticked box is an answer, and so are
 * several, their places given in order with commas (more than one is graded as wrong); boxes with
 * no mark of half a point or more are blank; a smaller or fainter mark in any box makes the reading
 * unclear. */
export function readTickBoxes(
  page: Gray,
  project: Projection,
  boxes: ReadonlyArray<Readonly<Rect>>,
  level: number,
): Reading {
  const inset = insetOf(project, boxes[0]!)
  const looks = boxes.map(([x, y, width, height]) => {
    const inside: Rect = [x + inset, y + inset, width - 2 * inset, height - 2 * inset]
    return lookInBox(cutPicture(page, project, inside, SCALE), level)
  })
  const text = looks.flatMap((look, index) => (look === 'ticked' ? [index] : [])).join(',')
  if (looks.includes('doubtful')) return { state: 'unclear', text, confidence: UNSURE }
  return { state: text ? 'read' : 'blank', text, confidence: 1 }
}

/** How far inside its printed outline a box is looked at, in points: a point and one scan pixel.
 * The outline is half a point wide each side, its blur on a scan reaches about half a point
 * further, a cut takes each sample unblended from the nearest scan pixel, and the blur reaches a
 * quarter point more where the scan sits slightly off (a mark close to a printed line can go
 * unseen). */
const insetOf = (project: Projection, box: Readonly<Rect>): number => 1 + scanPixel(project, box)

function lookInBox(crop: Gray, level: number): 'ticked' | 'doubtful' | 'empty' {
  // Ink counts only in marks of half a point, so specks do not add up to a tick.
  const inked = findMarks(crop, value => value < level)
    .filter(mark => longestSide(mark) >= LEAST_MARK)
    .reduce((sum, mark) => sum + mark.area, 0)
  if (inked / crop.data.length >= TICKED) return 'ticked'
  const hasMark = findMarks(crop, value => value <= traceLevel(level)).some(
    mark => !isOutlineBlur(mark, crop) && longestSide(mark) >= LEAST_MARK,
  )
  return hasMark ? 'doubtful' : 'empty'
}

/** A mark lying wholly in the cut-out's outermost quarter point, along one side, is the outline's
 * blur on a scan that sits slightly off; anything reaching further in is looked at. */
const isOutlineBlur = ({ left, top, right, bottom }: Mark, crop: Gray): boolean =>
  bottom === 0 || top === crop.height - 1 || right === 0 || left === crop.width - 1
