/** Reads the number written in a row of cells. */
import type { Rect } from '../paper/measurements'
import { digitImage } from './digit-image'
import { readDigit } from './digits'
import { faintLevel, findInk, LEAST_UNREAD, traceLevel } from './ink'
import {
  type Bounds,
  boundsOf,
  findMarks,
  hasHole,
  longestSide,
  type Mark,
  marksFarApart,
} from './marks'
import type { Gray } from './pixels'
import { cutPicture, type Point, type Projection, scanPixel } from './projection'
import { type Reading, UNSURE } from './reading'

/** How far beyond a row's printed outlines, in points, the row is looked at for marks. */
export const ROW_MARGIN = 2

/** How far inside its printed outline, in points, a cell is read. */
const CELL_INSET = 3

/** A cell is read at this many samples a point. */
const SCALE = 3

/** Reads the number written in a row of cells on a scanned page, one character to a cell: digits,
 * with an optional minus sign before them and a decimal point between them. `cells` are the cells'
 * places on the printed page, left to right, `project` maps them onto the scan, and `level` is the
 * page's ink level.
 *
 * Each cell's inside, cut a little in from its printed outline, is read. The rest of the row is
 * looked at too, and writing the cells did not read alone makes the number `unclear`. */
export function readRow(
  page: Gray,
  project: Projection,
  cells: ReadonlyArray<Readonly<Rect>>,
  level: number,
): Reading {
  const insides = cells.map(([x, y, width, height]): Rect => [
    x + CELL_INSET,
    y + CELL_INSET,
    width - 2 * CELL_INSET,
    height - 2 * CELL_INSET,
  ])
  const crops = insides.map(inside => cutPicture(page, project, inside, SCALE))
  const reading = readCells(crops, level)
  if (reading.state === 'unclear' || !hasWritingOutside(page, project, cells, insides, level)) {
    return reading
  }
  return unclear(reading.text, reading.confidence)
}

const unclear = (text: string, confidence: number): Reading => ({
  state: 'unclear',
  text,
  confidence: Math.min(confidence, UNSURE),
})

/** What a row of cells holds. Because each cell holds one character, nothing has to be cut apart.
 * The number is `unclear`, for the instructor to look at, when a cell's reading left out some faint
 * writing or a line against its side, when an empty cell lies between written ones, or when a dash
 * or a dot is not where a minus sign or a decimal point belongs. */
function readCells(crops: Gray[], level: number): Reading {
  const symbols: ReadSymbol[] = []
  let clear = true
  let gap = false
  for (const crop of crops) {
    const { marks, missed, edge } = findInk(crop, level)
    if (missed || edge) clear = false
    if (!marks.length) {
      gap = symbols.length > 0
      continue
    }
    const symbol = readSymbol(crop, marks, !symbols.length)
    // Something is written after an empty cell.
    if (gap || !symbol.clear) clear = false
    symbols.push(symbol)
  }
  if (!symbols.length) return clear ? { state: 'blank', text: '', confidence: 1 } : unclear('', 0)

  const text = symbols.map(symbol => symbol.text).join('')
  const confidence = Math.min(...symbols.map(symbol => symbol.confidence))
  // A minus sign or a decimal point is told from a small digit or a speck less surely than a digit
  // from another, so a number written with either always waits for the instructor.
  if (!clear || !/^\d+$/.test(text)) return unclear(text, confidence)
  return { state: 'read', text, confidence, seen: symbols.map(symbol => symbol.seen) }
}

/** One cell's character. `clear` is false when it is not surely that, and the number then waits. */
interface ReadSymbol {
  text: string
  clear: boolean
  confidence: number
  /** Of a digit, the greatest chance any network gives each of the ten. */
  seen: number[]
}

function readSymbol(crop: Gray, marks: Mark[], isFirst: boolean): ReadSymbol {
  const bounds = boundsOf(marks)
  const { top, width, height } = bounds
  const middle = (top + height / 2) / crop.height
  if (isDash(bounds, crop)) {
    // A minus sign comes first, at about the middle of its cell.
    const clear = isFirst && middle >= 0.25 && middle <= 0.75
    return { text: '-', clear, confidence: 1, seen: [] }
  }
  if (isSmall(bounds, crop) && !hasHole(marks, crop.width)) {
    // A mark this small with no hole is a decimal point when it is about as wide as tall and sits
    // low in its cell; any other such mark is too small to be read, and the number waits. A small
    // loop is a digit, read below.
    const clear = height < 2 * width && width < 2 * height && middle >= 0.5
    return { text: '.', clear, confidence: 1, seen: [] }
  }
  return readAsDigit(crop, marks, bounds)
}

const isDash = ({ width, height }: Bounds, crop: Gray): boolean =>
  height < 0.25 * crop.height && width > 2 * height

const isSmall = ({ width, height }: Bounds, crop: Gray): boolean =>
  height < 0.15 * crop.height && width < 0.15 * crop.height

/** A symbol the networks were shown only part of, or find likelier to be no one digit, is not
 * trusted. Nor is one made of marks lying more than a point apart, such as a digit with a point
 * beside it or a dash under it: the strokes of one digit touch or nearly do, and the networks are
 * shown all a cell's marks as one symbol. */
function readAsDigit(crop: Gray, marks: Mark[], { width, height }: Bounds): ReadSymbol {
  const { image, whole } = digitImage(marks, crop.width)
  const { digit, single, confidence, seen } = readDigit(image)
  // The networks are shown a symbol without its size or place. A mark under a third of the cell's
  // read height, or wider than one and a half times its height, is not shaped as a digit is written
  // here: it may be a slanted minus sign or a large point.
  const shapedAsDigit = height >= crop.height / 3 && width <= 1.5 * height
  return {
    text: String(digit),
    clear: whole && single && shapedAsDigit && !marksFarApart(marks, crop.width),
    confidence,
    // Kept to six places: enough to compare with SEEN
    // (`src/grades/sureness.ts`), small enough to store with every box.
    seen: seen.map(chance => Math.round(chance * 1e6) / 1e6),
  }
}

/** How far from where a printed line should be, in points, it is left out of what is looked at: the
 * line is half a point wide each side, and a scan places it to within about a third of a point. Its
 * pale blur reaches a quarter point further. */
const LINE_REACH = 0.85
const BLUR_REACH = 1.1

/** Whether a mark any part of which lies outside every cell's inside is in the row, apart from the
 * printed lines. Such a mark of LEAST_UNREAD samples or more across, measured whole, is writing the
 * cells did not read alone: a point beside or against a line, a stroke in a cell's margin, a point
 * lying across the edge of a cell's read part, or a digit that reaches into the margin (a mark that
 * is small, or close to a printed line, can go unseen). */
function hasWritingOutside(
  page: Gray,
  project: Projection,
  cells: ReadonlyArray<Readonly<Rect>>,
  insides: Rect[],
  level: number,
): boolean {
  const band = bandAround(cells)
  const picture = cutPicture(page, project, band, SCALE)
  const placeOf = (index: number): Point => [
    band[0] + ((index % picture.width) + 0.5) / SCALE,
    band[1] + (Math.floor(index / picture.width) + 0.5) / SCALE,
  ]
  // One scan pixel more is left out, since a cut takes each sample unblended from the nearest scan
  // pixel.
  const pixel = scanPixel(project, cells[0]!)
  const [trace, faint] = [traceLevel(level), faintLevel(level)]
  const isWriting = picture.data.map((value, index) => {
    if (value > trace) return 0
    const off = Math.min(...cells.map(cell => distanceToOutline(placeOf(index), cell)))
    const isLine = off < LINE_REACH + pixel || (off < BLUR_REACH + pixel && value >= faint)
    return isLine ? 0 : 1
  })
  const isRead = (index: number) => insides.some(inside => isInside(placeOf(index), inside))
  return findMarks({ ...picture, data: isWriting }, value => value === 1).some(
    mark => longestSide(mark) >= LEAST_UNREAD && !mark.pixels.every(isRead),
  )
}

function bandAround(cells: ReadonlyArray<Readonly<Rect>>): Rect {
  const left = cells[0]![0] - ROW_MARGIN
  const top = Math.min(...cells.map(([, y]) => y)) - ROW_MARGIN
  const right = Math.max(...cells.map(([x, , width]) => x + width)) + ROW_MARGIN
  const bottom = Math.max(...cells.map(([, y, , height]) => y + height)) + ROW_MARGIN
  return [left, top, right - left, bottom - top]
}

const isInside = ([px, py]: Point, [x, y, width, height]: Rect): boolean =>
  px >= x && py >= y && px < x + width && py < y + height

function distanceToOutline([px, py]: Point, [x, y, width, height]: Readonly<Rect>): number {
  const toSegment = (x0: number, y0: number, x1: number, y1: number) =>
    Math.hypot(px - Math.min(Math.max(px, x0), x1), py - Math.min(Math.max(py, y0), y1))
  const [right, bottom] = [x + width, y + height]
  return Math.min(
    toSegment(x, y, right, y),
    toSegment(x, bottom, right, bottom),
    toSegment(x, y, x, bottom),
    toSegment(right, y, right, bottom),
  )
}
