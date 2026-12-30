/** Finds the writing in a picture of the name box. */
import { boundsOf, findMarks, type Mark } from '../scan/marks'
import type { Gray } from '../scan/pixels'
import { NAME_SCALE } from '../scan/read-boxes'

/** The edge of a box's picture that may hold its printed outline: 3 points. */
const OUTLINE_WIDTH = 3 * NAME_SCALE

/** The writing in a picture of the name box, cut close with paper as white,
 * or null when nothing is written. The box's own outline is left out. */
export function cropToWriting(picture: Gray): Gray | null {
  const inner = withoutOutline(picture)
  if (inner.width < 8 || inner.height < 8) return null
  // Paper is the brightness most of the picture has. Writing is anything an eighth darker: pencil
  // is faint, and this only finds where the writing lies; the model is given the grey picture
  // itself.
  const paper = [...inner.data].sort((a, b) => a - b)[Math.floor(inner.data.length * 0.8)]!
  const strokes = findMarks(inner, value => value < paper * 0.88).filter(
    mark => mark.area >= 9 && !isLeftOfOutline(mark, inner),
  )
  if (!strokes.length) return null
  const { left, top, width, height } = boundsOf(strokes)
  // A tenth of the writing's height around it: the model reads lines cut close.
  const margin = Math.round(height * 0.1)
  const writing = cutOut(
    inner,
    left - margin,
    top - margin,
    width + 2 * margin,
    height + 2 * margin,
  )
  return {
    ...writing,
    data: writing.data.map(value => Math.min(255, Math.round((value * 255) / paper))),
  }
}

const withoutOutline = (picture: Gray): Gray =>
  cutOut(
    picture,
    OUTLINE_WIDTH,
    OUTLINE_WIDTH,
    Math.max(0, picture.width - 2 * OUTLINE_WIDTH),
    Math.max(0, picture.height - 2 * OUTLINE_WIDTH),
  )

/** Part of a picture. What of it lies outside the picture is white. */
function cutOut(picture: Gray, left: number, top: number, width: number, height: number): Gray {
  const data = new Uint8Array(width * height).fill(255)
  for (let y = Math.max(0, -top); y < Math.min(height, picture.height - top); y++) {
    for (let x = Math.max(0, -left); x < Math.min(width, picture.width - left); x++) {
      data[y * width + x] = picture.data[(top + y) * picture.width + left + x]!
    }
  }
  return { width, height, data }
}

/** A sliver of the printed outline, left by a page that sits slightly off: thin, long, and at the
 * edge of the picture. */
function isLeftOfOutline({ left, top, right, bottom, width, height }: Mark, inside: Gray): boolean {
  const atEdge = left < 3 || top < 3 || right > inside.width - 4 || bottom > inside.height - 4
  const across = width > inside.width * 0.4 && height < 9
  const down = height > inside.height * 0.6 && width < 9
  return atEdge && (across || down)
}
