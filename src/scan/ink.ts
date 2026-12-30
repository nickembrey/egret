/** What is ink in a picture of a box, and what is paper. */
import { findMarks, longestSide, type Mark } from './marks'
import type { Gray } from './pixels'

/** Ink is clearly darker than paper: below this share of the paper's brightness. */
const CLEARLY_INK = 0.72

/** Pencil can be only a little darker than paper: strokes are followed up to
 * this share of the paper's brightness. */
const FAINT_INK = 0.88

/** Below this share of the paper's brightness a mark may be writing; lighter
 * than this is not seen at all (a faint mark can go unseen). */
const TRACE_OF_INK = 0.92

/** A mark of fewer samples than this is a speck, too small to be a character: a point is three
 * samples each way. */
const LEAST_WRITING = 9

/** A speck is not read, but it is not passed over either: one this many samples across, two thirds
 * of a point, makes the number wait for the instructor. Only a smaller one is taken for dust. */
export const LEAST_UNREAD = 2

/** The brightness most of an image has, which is its paper's. */
function paperBrightness(image: Gray): number {
  const sample: number[] = []
  for (let index = 0; index < image.data.length; index += 17) sample.push(image.data[index]!)
  sample.sort((a, b) => a - b)
  return sample[Math.floor(sample.length * 0.8)] ?? 255
}

/** The brightness below which a pixel is clearly ink: well darker than the page's paper. */
export const inkLevel = (page: Gray): number => paperBrightness(page) * CLEARLY_INK

/** The brightness below which a pixel may be a trace of writing, on a page whose ink level is
 * `level`. */
export const traceLevel = (level: number): number => (level * TRACE_OF_INK) / CLEARLY_INK

/** The brightness up to which a stroke is followed, on a page whose ink level is `level`. */
export const faintLevel = (level: number): number => (level * FAINT_INK) / CLEARLY_INK

/** The marks in the cut-out of a cell that are large enough to be read, left to right, at a level
 * set by the writing's own darkness. `missed` says that something else in the cell may be writing,
 * be it a speck (see LEAST_UNREAD) or a paler stretch of a stroke; `edge` that a thin line against
 * a side, the top or the bottom was left out, which may be writing too. `level` is the page's ink
 * level.
 *
 * The cut-out starts three points inside the printed outline, which a scan places to within about a
 * third of a point, so no part of the outline is in it: every mark in it is writing or a speck. */
export function findInk(
  crop: Gray,
  level: number,
): { marks: Mark[]; missed: boolean; edge: boolean } {
  // Paper is this cell's own, so that a shadow is not writing; where most of the cell is dark, the
  // page's.
  const own = paperBrightness(crop)
  const paper = own > level ? own : level / CLEARLY_INK
  const all = writingBelow(crop, writingLevel(crop, level, paper))
  const marks = all.filter(mark => !isLineAtSide(mark, crop)).sort((a, b) => a.left - b.left)
  return {
    marks,
    missed: hasUnreadInk(crop, all, paper * TRACE_OF_INK),
    edge: marks.length < all.length,
  }
}

const writingBelow = (crop: Gray, level: number): Mark[] =>
  findMarks(crop, value => value < level).filter(mark => mark.area >= LEAST_WRITING)

/** Ink counts from the page's level for a pen. For pencil it counts from nearer the paper: two
 * thirds of the way from the darkness of the strokes themselves, so that a stroke's lighter
 * stretches stay part of it. */
function writingLevel(crop: Gray, level: number, paper: number): number {
  const faint = paper * FAINT_INK
  const shades = writingBelow(crop, faint)
    .flatMap(mark => mark.pixels.map(index => crop.data[index]!))
    .sort((a, b) => a - b)
  if (!shades.length) return level
  const stroke = shades[Math.floor(shades.length * 0.1)]!
  return Math.min(faint, Math.max(level, stroke + 0.65 * (paper - stroke)))
}

/** A mark this near a side of the cut-out, in samples, is against it. */
const AGAINST = 3

/** A line is thinner than this, in samples, and more than so many times as long as it is thick. */
const LINE = { thinnerThan: 9, longer: 2.2, leastUpright: 12 }

/** A thin upright line right against the left or right side, or a thin line along the top or the
 * bottom, may be part of the answer or may be a stray stroke: it is kept out of the reading, and
 * the reading is not trusted. Read as writing, the first is a 1 that nobody wrote; read with a
 * digit under it, the second can make a 1 a 7. */
function isLineAtSide({ left, top, right, bottom, width, height }: Mark, crop: Gray): boolean {
  const upright =
    width < LINE.thinnerThan && height >= LINE.leastUpright && height > LINE.longer * width
  const level = height < LINE.thinnerThan && width > LINE.longer * height
  return (
    (upright && (left < AGAINST || right >= crop.width - AGAINST)) ||
    (level && (top < AGAINST || bottom >= crop.height - AGAINST))
  )
}

/** How far a mark's soft edge reaches from the stroke, in samples, under a point: a scan pixel and
 * a sample. */
const SOFT_EDGE = 2

/** Whether some mark, down to the faintest seen, is not in what was read. A mark not touching what
 * was read, however close, was not read. A mark touching it may be its soft edge; ink of it further
 * out than that is a pale stretch of the stroke that the reading left out. Either counts
 * from LEAST_UNREAD samples across. */
function hasUnreadInk(crop: Gray, read: Mark[], trace: number): boolean {
  const taken = new Uint8Array(crop.width * crop.height)
  for (const mark of read) for (const index of mark.pixels) taken[index] = 1
  let near = taken
  for (let step = 0; step < SOFT_EDGE; step++) near = widened(near, crop.width, crop.height)
  return findMarks(crop, value => value <= trace)
    .flatMap(mark => {
      if (!mark.pixels.some(index => taken[index])) return [mark]
      const beyond = new Uint8Array(crop.data.length)
      for (const index of mark.pixels) if (!near[index]) beyond[index] = 1
      return findMarks({ ...crop, data: beyond }, value => value === 1)
    })
    .some(mark => longestSide(mark) >= LEAST_UNREAD)
}

/** A shape with one more sample on every side, the corners included. */
function widened(shape: Uint8Array, width: number, height: number) {
  const wider = shape.slice()
  for (const [index, on] of shape.entries()) {
    if (!on) continue
    const x = index % width
    const y = (index - x) / width
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        wider[ny * width + nx] = 1
      }
    }
  }
  return wider
}
