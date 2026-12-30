import { createCanvas, loadImage } from '@napi-rs/canvas'
import jsQR from 'jsqr'
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import QRCode from 'qrcode'
import {
  affine,
  components,
  projection,
  threshold,
  type Gray,
  type Point,
  type Projection,
} from './image'
import { MARKS, MARK_SIZE, QR } from './pdf'
import { messageOf } from './shared/errors'

/** Scans are read at about 200 dots per inch of a Letter page; more adds time, not accuracy. */
const SCAN_WIDTH = 1700
/** pdf.js decodes the black-and-white images most scanners save (CCITT, JBIG2) and JPEG 2000 with
 * the decoders it ships in this folder. In Node it reads them by file path, written with forward
 * slashes on every system. */
const PDF_DECODERS =
  join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'wasm')
    .split(sep)
    .join('/') + '/'

export interface ScanPage {
  gray: Gray
  rgba: Uint8ClampedArray
}

function grayOf(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8Array(width * height)
  for (let index = 0; index < data.length; index++) {
    data[index] = Math.round(
      0.299 * rgba[index * 4]! + 0.587 * rgba[index * 4 + 1]! + 0.114 * rgba[index * 4 + 2]!,
    )
  }
  return { width, height, data }
}

const openPdf = (file: Uint8Array) =>
  getDocument({ data: new Uint8Array(file), verbosity: 0, wasmUrl: PDF_DECODERS }).promise

/** How many pages a PDF has, when it can be opened. */
export async function pagesIn(file: Uint8Array): Promise<number | undefined> {
  try {
    const pdf = await openPdf(file)
    const pages = pdf.numPages
    await pdf.loadingTask.destroy()
    return pages
  } catch {
    return undefined
  }
}

/** One page of a scanned file, or why that page could not be opened. */
export type ScannedPage = { page: ScanPage } | { unopened: string }

/** Every page of a scanned PDF, or the one page of a PNG or JPEG image, in order. A page of a PDF
 * that cannot be opened is given as that, and the pages the file still shows after it follow; a PDF
 * damaged there can show fewer pages than it has. A file that cannot be opened at all throws. */
export async function* scannedPages(file: Uint8Array): AsyncGenerator<ScannedPage> {
  if (Buffer.from(file.subarray(0, 5)).toString('latin1') === '%PDF-') {
    const pdf = await openPdf(file)
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        let scanned: ScannedPage
        try {
          const page = await pdf.getPage(number)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({
            scale: SCAN_WIDTH / Math.min(base.width, base.height),
          })
          const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
          const context = canvas.getContext('2d')
          context.fillStyle = '#fff'
          context.fillRect(0, 0, canvas.width, canvas.height)
          await page.render({ canvasContext: context as never, viewport, canvas: canvas as never })
            .promise
          const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
          scanned = { page: { rgba, gray: grayOf(rgba, canvas.width, canvas.height) } }
          page.cleanup()
        } catch (error) {
          scanned = { unopened: messageOf(error) }
        }
        yield scanned
      }
    } finally {
      await pdf.loadingTask.destroy()
    }
    return
  }
  const image = await loadImage(Buffer.from(file))
  // Scaled to the size PDFs are read at, up or down.
  const scale = SCAN_WIDTH / Math.min(image.width, image.height)
  const canvas = createCanvas(Math.round(image.width * scale), Math.round(image.height * scale))
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  // An image made larger is not blended, so a faint stroke one of its pixels wide keeps its
  // darkness.
  if (scale > 1) context.imageSmoothingEnabled = false
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
  yield { page: { rgba, gray: grayOf(rgba, canvas.width, canvas.height) } }
}

/** Every page of a scanned file; a page that cannot be opened throws. */
export async function* scanPages(file: Uint8Array): AsyncGenerator<ScanPage> {
  for await (const scanned of scannedPages(file)) {
    if ('unopened' in scanned) throw new Error(scanned.unopened)
    yield scanned.page
  }
}

export function pngOf(image: Gray): Buffer {
  const canvas = createCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  const pixels = context.createImageData(image.width, image.height)
  image.data.forEach((value, index) => {
    pixels.data.set([value, value, value, 255], index * 4)
  })
  context.putImageData(pixels, 0, 0)
  return canvas.toBuffer('image/png')
}

type Spot = { x: number; y: number }
/** The page's QR code: its text and the centres of its three large squares.
 * The reader can miss a code whose squares fall badly on the pixel grid, so a
 * page it misses is tried again at a few other sizes. */
function findCode(scan: ScanPage): {
  data: string
  location: Record<
    'topLeftFinderPattern' | 'topRightFinderPattern' | 'bottomLeftFinderPattern',
    Spot
  >
} | null {
  const { width, height } = scan.gray
  const direct = jsQR(scan.rgba, width, height)
  if (direct) return direct
  const source = createCanvas(width, height)
  const context = source.getContext('2d')
  const pixels = context.createImageData(width, height)
  pixels.data.set(scan.rgba)
  context.putImageData(pixels, 0, 0)
  for (const factor of [0.8, 1.25, 0.62, 0.9]) {
    const resized = createCanvas(Math.round(width * factor), Math.round(height * factor))
    const brush = resized.getContext('2d')
    brush.drawImage(source, 0, 0, resized.width, resized.height)
    const again = jsQR(
      brush.getImageData(0, 0, resized.width, resized.height).data,
      resized.width,
      resized.height,
    )
    if (!again) continue
    const back = (spot: Spot): Spot => ({
      x: (spot.x * width) / resized.width,
      y: (spot.y * height) / resized.height,
    })
    return {
      data: again.data,
      location: {
        topLeftFinderPattern: back(again.location.topLeftFinderPattern),
        topRightFinderPattern: back(again.location.topRightFinderPattern),
        bottomLeftFinderPattern: back(again.location.bottomLeftFinderPattern),
      },
    }
  }
  return null
}

export interface PageCode {
  printing: string
  paper: number
  page: number
}
export interface LocatedPage extends PageCode {
  project: Projection
  marksFound: number
}

/** Finds a scanned page's code and its corner marks, at any rotation, and
 * returns the map from the printed page onto the scan. */
export function locatePage(scan: ScanPage): LocatedPage {
  const { gray } = scan
  const found = findCode(scan)
  if (!found) {
    throw new Error(
      'no page code found; the page may not be an Egret paper, or its top right corner is cut off',
    )
  }
  const match = /^PL1:([A-Z2-9]{4}):(\d{1,3}):(\d{1,2})$/.exec(found.data)
  if (!match) throw new Error(`the page code "${found.data}" is not an Egret page code`)

  // The three large squares of the code give a first, rough map of the page.
  const count = QRCode.create(found.data, { errorCorrectionLevel: 'Q' }).modules.size
  const module = QR.size / (count + 2 * QR.quietModules)
  const near = QR.x + (QR.quietModules + 3.5) * module
  const far = (start: number) => start + (QR.quietModules + count - 3.5) * module
  const top = QR.y + (QR.quietModules + 3.5) * module
  const finders: Point[] = [
    [near, top],
    [far(QR.x), top],
    [near, far(QR.y)],
  ]
  const {
    topLeftFinderPattern: a,
    topRightFinderPattern: b,
    bottomLeftFinderPattern: c,
  } = found.location
  const rough = affine(finders, [
    [a.x, a.y],
    [b.x, b.y],
    [c.x, c.y],
  ])
  const pixelsPerPoint = Math.hypot(b.x - a.x, b.y - a.y) / (finders[1]![0] - finders[0]![0])

  // Solid squares of the right size are looked for on a half-size copy, which
  // is enough to place them to within half a pixel.
  const half: Gray = {
    width: gray.width >> 1,
    height: gray.height >> 1,
    data: new Uint8Array((gray.width >> 1) * (gray.height >> 1)),
  }
  for (let y = 0; y < half.height; y++) {
    for (let x = 0; x < half.width; x++) {
      const index = 2 * y * gray.width + 2 * x
      half.data[y * half.width + x] = Math.min(
        gray.data[index]!,
        gray.data[index + 1]!,
        gray.data[index + gray.width]!,
        gray.data[index + gray.width + 1]!,
      )
    }
  }
  const level = threshold(half)
  const side = (MARK_SIZE * pixelsPerPoint) / 2
  const candidates = components(half, value => value <= level)
    .filter(blob => {
      const width = blob.right - blob.left + 1
      const height = blob.bottom - blob.top + 1
      return (
        width > side * 0.6 &&
        width < side * 1.7 &&
        height > side * 0.6 &&
        height < side * 1.7 &&
        width / height > 0.7 &&
        width / height < 1.43 &&
        blob.area / (width * height) > 0.45
      )
    })
    .map((blob): Point => [(2 * blob.sumX) / blob.area + 1, (2 * blob.sumY) / blob.area + 1])

  const centres = MARKS.map(([x, y]): Point => [x + MARK_SIZE / 2, y + MARK_SIZE / 2])
  const predicted = centres.map(rough)
  const reach =
    0.12 * Math.hypot(predicted[3]![0] - predicted[0]![0], predicted[3]![1] - predicted[0]![1])
  const used = new Set<number>()
  const from: Point[] = []
  const to: Point[] = []
  predicted.forEach((guess, index) => {
    let best = -1
    let distance = reach
    candidates.forEach((candidate, position) => {
      const away = Math.hypot(candidate[0] - guess[0], candidate[1] - guess[1])
      if (away < distance && !used.has(position)) {
        best = position
        distance = away
      }
    })
    if (best >= 0) {
      used.add(best)
      from.push(centres[index]!)
      to.push(candidates[best]!)
    }
  })
  if (from.length < 4) {
    throw new Error(
      `only ${from.length} of the four corner marks were found; scan the whole page, flat`,
    )
  }
  // The map from the four marks must also put the code's three squares where they were found; if
  // not, a mark was matched to something else, or the page is not flat, and its boxes cannot be
  // found.
  const project = projection(from, to)
  const off = Math.max(
    ...finders.map((finder, index) => {
      const found = [a, b, c][index]!
      const [x, y] = project(finder)
      return Math.hypot(x - found.x, y - found.y)
    }),
  )
  if (off > 2 * pixelsPerPoint) {
    throw new Error(
      'the corner marks and the page code do not agree on where the page lies; scan the page flat',
    )
  }
  return {
    printing: match[1]!,
    paper: Number(match[2]),
    page: Number(match[3]),
    marksFound: from.length,
    project,
  }
}
