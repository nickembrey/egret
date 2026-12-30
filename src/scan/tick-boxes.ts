/** Reads which of the boxes beside the choices are ticked. */
import { scanPixel } from './cells'
import { longestSide, traceLevel } from './ink'
import { type Mark, findMarks, type Gray } from './pixels'
import { cutPicture, type Projection } from './projection'
import type { Reading } from './reading'

/** Reads a question's tick boxes on a scanned page. Each box is looked at
 * from a point and one scan pixel inside its printed outline: the outline is
 * half a point wide each side, its blur on a scan reaches about half a point
 * further, a cut takes each sample unblended from the nearest scan pixel, and
 * the blur reaches a quarter point more where the scan sits slightly off
 * (a mark close to a printed line can go unseen).
 * A box marked in ink, over 6 percent of it, is ticked. One ticked box is an
 * answer, and so are several, their places given in order with commas (more
 * than one is graded as wrong); boxes with no mark of half a
 * point or more are blank; a smaller or fainter mark in any box makes the
 * reading unclear. */
export function readTickBoxes(
  page: Gray,
  project: Projection,
  boxes: ReadonlyArray<readonly [number, number, number, number]>,
  level: number,
): Reading {
  const SCALE = 4
  const INSET = 1 + scanPixel(project, boxes[0]!)
  const trace = traceLevel(level)
  const looks = boxes.map(([x, y, width, height]) => {
    const crop = cutPicture(
      page,
      project,
      [x + INSET, y + INSET, width - 2 * INSET, height - 2 * INSET],
      SCALE,
    )
    // A mark lying wholly in the cut-out's outermost quarter point, along one side, is the
    // outline's blur on a scan that sits slightly off; anything reaching further in is looked at.
    // Half a point is two samples here.
    const edge = (blob: Mark) =>
      blob.bottom === 0 ||
      blob.top === crop.height - 1 ||
      blob.right === 0 ||
      blob.left === crop.width - 1
    // Ink counts only in marks of that size, so specks do not add up to a tick.
    const dark = findMarks(crop, value => value < level)
      .filter(blob => longestSide(blob) >= 2)
      .reduce((sum, blob) => sum + blob.area, 0)
    return {
      ink: dark / crop.data.length,
      mark: findMarks(crop, value => value <= trace).some(
        blob => !edge(blob) && longestSide(blob) >= 2,
      ),
    }
  })
  const marked = looks.flatMap((look, index) => (look.ink >= 0.06 ? [index] : []))
  const doubtful = looks.some(look => look.ink < 0.06 && look.mark)
  if (!marked.length && !doubtful) return { state: 'blank', text: '', confidence: 1 }
  if (doubtful) return { state: 'unclear', text: marked.join(','), confidence: 0.5 }
  return { state: 'read', text: marked.join(','), confidence: 1 }
}
