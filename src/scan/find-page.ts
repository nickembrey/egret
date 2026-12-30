/** Finds which page of which paper a scan is of, and how it lies. */
import QRCode from 'qrcode'
import { CORNER_MARK_SIZE, CORNER_MARKS, QR } from '../paper/measurements'
import { type CodeSquares, findCode } from './find-code'
import { findMarks, type Mark } from './marks'
import type { ScanPage } from './open-scan'
import { type Gray, threshold } from './pixels'
import { affineFrom, type Point, type Projection, projectionFrom } from './projection'

interface PageCode {
  printing: string
  paper: number
  page: number
}

interface LocatedPage extends PageCode {
  project: Projection
  marksFound: number
}

/** No code was found on a page: it is not an Egret paper, or an empty back. */
export class NoPageCode extends Error {
  constructor() {
    super(
      'no page code found; the page may not be an Egret paper, or its top right corner is cut off',
    )
  }
}

/** Finds a scanned page's code and its corner marks, at any rotation, and
 * returns the map from the printed page onto the scan. */
export function locatePage(scan: ScanPage): LocatedPage {
  const code = findCode(scan)
  if (!code) throw new NoPageCode()
  const pageCode = parsePageCode(code.text)
  const printed = printedSquares(code.text)
  // The three large squares of the code give a first, rough map of the page.
  const rough = affineFrom(printed, code.squares)
  const pixelsPerPoint =
    distance(code.squares[0], code.squares[1]) / distance(printed[0], printed[1])
  const project = mapFromCorners(rough, findSquares(scan.gray, CORNER_MARK_SIZE * pixelsPerPoint))
  requireAgreement(project, printed, code.squares, pixelsPerPoint)
  return { ...pageCode, marksFound: CORNER_MARKS.length, project }
}

function parsePageCode(text: string): PageCode {
  const match = /^PL1:([A-Z2-9]{4}):(\d{1,3}):(\d{1,2})$/.exec(text)
  if (!match) throw new Error(`the page code "${text}" is not an Egret page code`)
  return { printing: match[1]!, paper: Number(match[2]), page: Number(match[3]) }
}

const distance = ([ax, ay]: Point, [bx, by]: Point): number => Math.hypot(bx - ax, by - ay)

/** Where the centres of a code's three large squares are printed. Each square is seven modules
 * across, so its centre is three and a half in from the code's side. */
function printedSquares(text: string): CodeSquares {
  const count = QRCode.create(text, { errorCorrectionLevel: 'Q' }).modules.size
  const module = QR.size / (count + 2 * QR.quietModules)
  const near = (start: number) => start + (QR.quietModules + 3.5) * module
  const far = (start: number) => start + (QR.quietModules + count - 3.5) * module
  return [
    [near(QR.x), near(QR.y)],
    [far(QR.x), near(QR.y)],
    [near(QR.x), far(QR.y)],
  ]
}

/** The centres of the solid squares on a scan that are about `side` pixels across. They are looked
 * for on a half-size copy, which is enough to place them to within half a pixel. */
function findSquares(gray: Gray, side: number): Point[] {
  const half = halfSize(gray)
  const level = threshold(half)
  return findMarks(half, value => value <= level)
    .filter(mark => isSolidSquare(mark, side / 2))
    .map(mark => {
      const [x, y] = centreOfWeight(mark, half.width)
      return [2 * x + 1, 2 * y + 1]
    })
}

/** Half the size across and down, with the darkest of each four pixels. */
function halfSize({ width, height, data }: Gray): Gray {
  const half = {
    width: width >> 1,
    height: height >> 1,
    data: new Uint8Array((width >> 1) * (height >> 1)),
  }
  for (let y = 0; y < half.height; y++) {
    for (let x = 0; x < half.width; x++) {
      const index = 2 * y * width + 2 * x
      half.data[y * half.width + x] = Math.min(
        data[index]!,
        data[index + 1]!,
        data[index + width]!,
        data[index + width + 1]!,
      )
    }
  }
  return half
}

/** A square may be turned, blurred or a little cut off. */
function isSolidSquare({ width, height, area }: Mark, side: number): boolean {
  const isAbout = (length: number) => length > side * 0.6 && length < side * 1.7
  const ratio = width / height
  return (
    isAbout(width) &&
    isAbout(height) &&
    ratio > 0.7 &&
    ratio < 1.43 &&
    area / (width * height) > 0.45
  )
}

function centreOfWeight({ pixels, area }: Mark, imageWidth: number): Point {
  let across = 0
  let down = 0
  for (const index of pixels) {
    across += index % imageWidth
    down += Math.floor(index / imageWidth)
  }
  return [across / area, down / area]
}

/** How far from where the code puts it a corner mark is looked for, as a share of the way between
 * two opposite corners. */
const CORNER_REACH = 0.12

/** The map from the four corner marks, each taken as the square nearest where the rough map puts
 * it. */
function mapFromCorners(rough: Projection, squares: Point[]): Projection {
  const corners = CORNER_MARKS.map(([x, y]): Point => [
    x + CORNER_MARK_SIZE / 2,
    y + CORNER_MARK_SIZE / 2,
  ])
  const expected = corners.map(rough)
  const reach = CORNER_REACH * distance(expected[0]!, expected[3]!)
  const free = new Set(squares)
  const found = expected.flatMap(place => {
    const square = nearest(place, free, reach)
    if (!square) return []
    free.delete(square)
    return [square]
  })
  if (found.length < corners.length) {
    throw new Error(
      `only ${found.length} of the four corner marks were found; scan the whole page, flat`,
    )
  }
  return projectionFrom(corners, found)
}

function nearest(place: Point, points: Iterable<Point>, reach: number): Point | null {
  let best: Point | null = null
  let least = reach
  for (const point of points) {
    const away = distance(place, point)
    if (away >= least) continue
    best = point
    least = away
  }
  return best
}

/** The map from the four marks must also put the code's three squares where they were found, to
 * within two points; if not, a mark was matched to something else, or the page is not flat, and its
 * boxes cannot be found. */
function requireAgreement(
  project: Projection,
  printed: CodeSquares,
  found: CodeSquares,
  pixelsPerPoint: number,
): void {
  const off = Math.max(...printed.map((square, index) => distance(project(square), found[index]!)))
  if (off <= 2 * pixelsPerPoint) return
  throw new Error(
    'the corner marks and the page code do not agree on where the page lies; scan the page flat',
  )
}
