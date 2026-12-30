/** What is ink in a picture of a box, and what is paper. */
import { type Mark, findMarks, type Gray } from './pixels'

/** Ink is clearly darker than paper: below this share of the paper's brightness. */
export const CLEARLY_INK = 0.72

/** Pencil can be only a little darker than paper: strokes are followed up to
 * this share of the paper's brightness. */
export const FAINT_INK = 0.88

/** Below this share of the paper's brightness a mark may be writing; lighter
 * than this is not seen at all (a faint mark can go unseen). */
const TRACE_OF_INK = 0.92

/** The brightness most of an image has, which is its paper's. */
function paperBrightness(image: Gray): number {
  const sample: number[] = []
  for (let index = 0; index < image.data.length; index += 17) sample.push(image.data[index]!)
  sample.sort((a, b) => a - b)
  return sample[Math.floor(sample.length * 0.8)] ?? 255
}

/** The brightness below which a pixel is clearly ink: well darker than the page's paper. */
export function inkLevel(page: Gray): number {
  return paperBrightness(page) * CLEARLY_INK
}

/** The brightness below which a pixel may be a trace of writing, on a page whose ink level is
 * `level`. */
export function traceLevel(level: number): number {
  return (level * TRACE_OF_INK) / CLEARLY_INK
}

/** The ink in the cut-out of a number box: its blobs, left to right, at a
 * level set by the writing's own darkness, without specks. `missed` says
 * that some trace darker than paper was left out of them; `edge` that a thin
 * line against a side, the top or the bottom was, which may be writing. `level` is
 * the page's ink level. */
/** How far a mark reaches across or down, in samples. */
export const longestSide = (blob: Mark) =>
  Math.max(blob.right - blob.left, blob.bottom - blob.top) + 1

export function findInk(
  crop: Gray,
  level: number,
): { blobs: Mark[]; missed: boolean; edge: boolean } {
  // The cut-out starts three points inside the printed outline, which a scan places to within about
  // a third of a point, so no part of the outline is in it: every mark in it is writing or a speck.
  const marks = (image: Gray, below: number) =>
    findMarks(image, value => value < below).filter(blob => blob.area >= 9)

  // Paper is this cell's own, so that a shadow is not writing; where most of the cell is dark, the
  // page's.
  const own = paperBrightness(crop)
  const paper = own > level ? own : level / CLEARLY_INK
  const faint = paper * FAINT_INK
  const trace = paper * TRACE_OF_INK
  // Ink counts from the page's level for a pen. For pencil it counts from nearer the paper: two
  // thirds of the way from the darkness of the strokes themselves, so that a stroke's lighter
  // stretches stay part of it.
  const pale = marks(crop, faint)
  let ink = level
  if (pale.length) {
    const shades = pale
      .flatMap(blob => blob.pixels.map(index => crop.data[index]!))
      .sort((a, b) => a - b)
    const stroke = shades[Math.floor(shades.length * 0.1)]!
    ink = Math.min(faint, Math.max(level, stroke + 0.65 * (paper - stroke)))
  }
  // A thin upright line right against the left or right side, or a thin line along the top or the
  // bottom, may be part of the answer or may be a stray stroke: it is kept out of the reading, and
  // the reading is not trusted. Read as writing, the first is a 1 that nobody wrote; read with a
  // digit under it, the second can make a 1 a 7.
  const against = (blob: Mark) => {
    const width = blob.right - blob.left + 1
    const height = blob.bottom - blob.top + 1
    return (
      ((blob.left < 3 || blob.right > crop.width - 4) &&
        width < 9 &&
        height >= 12 &&
        height > 2.2 * width) ||
      ((blob.top < 3 || blob.bottom > crop.height - 4) && height < 9 && width > 2.2 * height)
    )
  }
  const all = marks(crop, ink)
  const blobs = all.filter(blob => !against(blob)).sort((a, b) => a.left - b.left)

  // Every mark down to the faintest seen must be what was read. A mark not touching what was read,
  // however close, was not read. A mark touching it may be its soft edge, which on a scan reaches a
  // scan pixel and a sample from the stroke (two samples, under a point); ink of it further out
  // than that is a pale stretch of the stroke that the reading left out. Either, half a point
  // across or more, was not read.
  const taken = new Uint8Array(crop.width * crop.height)
  for (const blob of all) for (const index of blob.pixels) taken[index] = 1
  let near = taken
  for (let pass = 0; pass < 2; pass++) {
    const wider = near.slice()
    near.forEach((on, index) => {
      if (!on) return
      const x = index % crop.width
      const y = (index - x) / crop.width
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx >= 0 && y + dy >= 0 && x + dx < crop.width && y + dy < crop.height) {
            wider[(y + dy) * crop.width + x + dx] = 1
          }
        }
      }
    })
    near = wider
  }
  const unread = findMarks(crop, value => value <= trace)
    .flatMap(blob => {
      if (!blob.pixels.some(index => taken[index])) return [blob]
      const beyond: Gray = {
        width: crop.width,
        height: crop.height,
        data: new Uint8Array(crop.width * crop.height).fill(255),
      }
      for (const index of blob.pixels) if (!near[index]) beyond.data[index] = 0
      return findMarks(beyond, value => value === 0)
    })
    .filter(blob => longestSide(blob) >= 2)
  const missed = unread.length > 0
  return { blobs, missed, edge: blobs.length < all.length }
}

/** Reads a handwritten number from its row of cells, one character to a cell:
 * digits, with an optional minus sign before them and a decimal point between
 * them. `level` is the page's ink level. Because each cell holds one
 * character, nothing has to be cut apart. The number is `unclear`, for the
 * instructor to look at, when a cell's reading left out some faint writing or
 * a line against its side, when an empty cell lies between written ones, or
 * when a dash or a dot is not where a minus sign or a decimal point belongs. */
/** Whether some of a cell's marks lie more than a point (three samples of paper, measured straight
 * across) from all the others. */
export function marksFarApart(crop: Gray, blobs: Mark[]): boolean {
  const places = blobs.map(blob =>
    blob.pixels.map(index => [index % crop.width, Math.floor(index / crop.width)] as const),
  )
  const close = (a: number, b: number) =>
    places[a]!.some(([ax, ay]) => places[b]!.some(([bx, by]) => Math.hypot(ax - bx, ay - by) <= 4))
  const joined = new Set([0])
  const queue = [0]
  while (queue.length) {
    const from = queue.pop()!
    blobs.forEach((_blob, other) => {
      if (!joined.has(other) && close(from, other)) {
        joined.add(other)
        queue.push(other)
      }
    })
  }
  return joined.size < blobs.length
}

/** Whether marks enclose some paper: a loop, as a zero or a six has. */
export function hasHole(crop: Gray, blobs: Mark[]): boolean {
  const left = Math.min(...blobs.map(blob => blob.left)) - 1
  const top = Math.min(...blobs.map(blob => blob.top)) - 1
  const width = Math.max(...blobs.map(blob => blob.right)) - left + 2
  const height = Math.max(...blobs.map(blob => blob.bottom)) - top + 2
  const ink = new Uint8Array(width * height)
  const outside = new Uint8Array(width * height)
  const stack = [0]
  for (const blob of blobs) {
    for (const pixel of blob.pixels) {
      ink[(((pixel / crop.width) | 0) - top) * width + ((pixel % crop.width) - left)] = 1
    }
  }
  // Paper reached from the edge of the marks' box is outside; any other paper is enclosed.
  outside[0] = 1
  while (stack.length) {
    const at = stack.pop()!
    const x = at % width
    const y = (at - x) / width
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ] as const) {
      const next = ny * width + nx
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && !ink[next] && !outside[next]) {
        outside[next] = 1
        stack.push(next)
      }
    }
  }
  return outside.some((value, index) => !value && !ink[index])
}
