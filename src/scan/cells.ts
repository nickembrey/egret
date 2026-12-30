/** Reads the number written in a row of cells. */
import { digitImage } from './digit-image'
import { readDigit } from './digits'
import {
  marksFarApart,
  CLEARLY_INK,
  longestSide,
  FAINT_INK,
  hasHole,
  findInk,
  traceLevel,
} from './ink'
import { findMarks, type Gray } from './pixels'
import { cutPicture, type Point, type Projection } from './projection'
import type { Reading } from './reading'

/** What a row of cells holds, with each cell's pixels that were read as part of the number. */
function readCells(cells: Gray[], level: number): { reading: Reading; used: Uint8Array[] } {
  const used = cells.map(crop => new Uint8Array(crop.width * crop.height))
  let text = ''
  let confidence = 1
  let clear = true
  let gap = false
  const seen: number[][] = []
  for (const [index, crop] of cells.entries()) {
    const { blobs, missed, edge } = findInk(crop, level)
    for (const blob of blobs) for (const pixel of blob.pixels) used[index]![pixel] = 1
    if (missed || edge) clear = false
    if (!blobs.length) {
      if (text) gap = true
      continue
    }
    // Something is written after an empty cell.
    if (gap) clear = false
    const width =
      Math.max(...blobs.map(blob => blob.right)) - Math.min(...blobs.map(blob => blob.left)) + 1
    const top = Math.min(...blobs.map(blob => blob.top))
    const height = Math.max(...blobs.map(blob => blob.bottom)) - top + 1
    if (height < 0.25 * crop.height && width > 2 * height) {
      // A minus sign comes first, at about the middle of its cell.
      if (text || top + height / 2 < 0.25 * crop.height || top + height / 2 > 0.75 * crop.height) {
        clear = false
      }
      text += '-'
    } else if (height < 0.15 * crop.height && width < 0.15 * crop.height && !hasHole(crop, blobs)) {
      // A mark this small with no hole is a decimal point when it is about as wide as tall and sits
      // low in its cell; any other such mark is too small to be read, and the number waits. A small
      // loop is a digit, read below.
      if (height >= 2 * width || width >= 2 * height || top + height / 2 < 0.5 * crop.height) {
        clear = false
      }
      text += '.'
    } else {
      // A symbol the networks were shown only part of, or find likelier to be no one digit, is not
      // trusted. Nor is one made of marks lying more than a point apart, such as a digit with a
      // point beside it or a dash under it: the strokes of one digit touch or nearly do, and the
      // networks are shown all a cell's marks as one symbol.
      const { image, whole } = digitImage(crop, blobs)
      const reading = readDigit(image)
      if (!whole || !reading.single || marksFarApart(crop, blobs)) clear = false
      // The networks are shown a symbol without its size or place. A mark under a third of the
      // cell's read height, or wider than one and a half times its height, is not shaped as a digit
      // is written here: it may be a slanted minus sign or a large point, and the number waits.
      if (height < crop.height / 3 || width > 1.5 * height) clear = false
      text += String(reading.digit)
      seen.push(reading.seen)
      confidence = Math.min(confidence, reading.confidence)
    }
  }
  if (!text) {
    return {
      used,
      reading: clear
        ? { state: 'blank', text: '', confidence: 1 }
        : { state: 'unclear', text: '', confidence: 0 },
    }
  }
  // A minus sign or a decimal point is told from a small digit or a speck less surely than a digit
  // from another, so a number written with either always waits for the instructor.
  if (!clear || !/^\d+$/.test(text)) {
    return { used, reading: { state: 'unclear', text, confidence: Math.min(confidence, 0.5) } }
  }
  // Kept to six places: enough to compare with SEEN, small enough to store with every box.
  return {
    used,
    reading: {
      state: 'read',
      text,
      confidence,
      seen: seen.map(row => row.map(chance => Math.round(chance * 1e6) / 1e6)),
    },
  }
}

/** How far beyond a row's printed outlines, in points, the row is looked at for marks. */
export const ROW_MARGIN = 2

/** Reads the number written in a row of cells on a scanned page. Each cell's
 * inside, cut a little in from its printed outline, is read; the rest of the
 * row is looked at too, with the printed outlines left out, and ink lying
 * wholly outside every cell's inside, such as a decimal point written on or
 * beside the line between two cells, makes the number `unclear`. `cells` are
 * the cells' places on the printed page, left to right, and `project` maps
 * them onto the scan. */
export function readRow(
  page: Gray,
  project: Projection,
  cells: ReadonlyArray<readonly [number, number, number, number]>,
  level: number,
): Reading {
  const SCALE = 3
  const inner = cells.map(([x, y, width, height]) => [x + 3, y + 3, width - 6, height - 6] as const)
  const crops = inner.map(rect => cutPicture(page, project, rect, SCALE))
  const { reading, used } = readCells(crops, level)
  // The row's band, at the same 3 pixels a point.
  const left = cells[0]![0] - ROW_MARGIN
  const top = Math.min(...cells.map(cell => cell[1])) - ROW_MARGIN
  const right = Math.max(...cells.map(([x, , width]) => x + width)) + ROW_MARGIN
  const bottom = Math.max(...cells.map(([, y, , height]) => y + height)) + ROW_MARGIN
  const band = cutPicture(page, project, [left, top, right - left, bottom - top], SCALE)
  const at = (index: number): Point => [
    left + ((index % band.width) + 0.5) / SCALE,
    top + (Math.floor(index / band.width) + 0.5) / SCALE,
  ]
  // How far a point lies from the nearest printed line of the cells around it.
  const segment = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) =>
    Math.hypot(px - Math.min(Math.max(px, x0), x1), py - Math.min(Math.max(py, y0), y1))
  const fromLine = ([px, py]: Point) =>
    Math.min(
      ...cells.flatMap(([x, y, width, height]) => [
        segment(px, py, x, y, x + width, y),
        segment(px, py, x, y + height, x + width, y + height),
        segment(px, py, x, y, x, y + height),
        segment(px, py, x + width, y, x + width, y + height),
      ]),
    )
  // Whether a sample of the band lies inside a cell's read part, where the cell's own reading
  // answers for it.
  const inside = (index: number) => {
    const [px, py] = at(index)
    return inner.some(
      ([x, y, width, height]) => px >= x && py >= y && px < x + width && py < y + height,
    )
  }
  // A mark any part of which lies outside those makes the number wait, apart from the printed
  // lines: the line, 0.85 of a point either side of where it should be (it is half a point wide
  // each side, and a scan places it to within about a third of a point) and one scan pixel more,
  // since a cut takes each sample unblended from the nearest scan pixel, and its pale blur a
  // quarter point further. Such a mark of two samples or more across, about half a point and
  // measured whole, is writing the cells did not read alone: a point beside or against a line, a
  // stroke in a cell's margin, a point lying across the edge of a cell's read part, or a digit that
  // reaches into the margin (a mark that is small, or close to a printed line, can go unseen).
  const faint = (level * FAINT_INK) / CLEARLY_INK
  const pixel = scanPixel(project, cells[0]!)
  const writing: Gray = {
    width: band.width,
    height: band.height,
    data: band.data.map((value, index) => {
      if (value > traceLevel(level)) return 255
      const off = fromLine(at(index))
      return off < 0.85 + pixel || (off < 1.1 + pixel && value >= faint) ? 255 : 0
    }),
  }
  const unread = findMarks(writing, value => value === 0).some(
    blob => longestSide(blob) >= 2 && !blob.pixels.every(inside),
  )
  return unread && reading.state !== 'unclear'
    ? { state: 'unclear', text: reading.text, confidence: Math.min(reading.confidence, 0.5) }
    : reading
}

/** The size of one of the scan's pixels, in points of the printed page, near a box. */
export function scanPixel(
  project: Projection,
  [x, y]: readonly [number, number, number, number],
): number {
  const [x0, y0] = project([x, y])
  const [x1, y1] = project([x + 10, y])
  return 10 / Math.hypot(x1 - x0, y1 - y0)
}
