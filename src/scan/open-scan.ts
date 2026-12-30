/** Opens a scanned file as pictures of its pages. */
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { type Canvas, createCanvas, loadImage, type SKRSContext2D } from '@napi-rs/canvas'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { messageOf } from '../shared/errors'
import type { Gray } from './pixels'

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

/** One page of a scanned file, or why that page could not be opened. */
type ScannedPage = { page: ScanPage } | { unopened: string }

/** Every page of a scanned PDF, or the one page of a PNG or JPEG image, in order. A page of a PDF
 * that cannot be opened is given as that, and the pages the file still shows after it follow; a PDF
 * damaged there can show fewer pages than it has. A file that cannot be opened at all throws. */
export async function* scannedPages(file: Uint8Array): AsyncGenerator<ScannedPage> {
  if (Buffer.from(file.subarray(0, 5)).toString('latin1') !== '%PDF-') {
    yield { page: await openPicture(file) }
    return
  }
  const pdf = await openPdf(file)
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      yield await openPdfPage(pdf, number).then(
        page => ({ page }),
        (error: unknown) => ({ unopened: messageOf(error) }),
      )
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
}

/** Every page of a scanned file; a page that cannot be opened throws. */
export async function* scanPages(file: Uint8Array): AsyncGenerator<ScanPage> {
  for await (const scanned of scannedPages(file)) {
    if ('unopened' in scanned) throw new Error(scanned.unopened)
    yield scanned.page
  }
}

const openPdf = (file: Uint8Array): Promise<PDFDocumentProxy> =>
  getDocument({ data: new Uint8Array(file), verbosity: 0, wasmUrl: PDF_DECODERS }).promise

/** How many pages a PDF has, when it can be opened. */
export async function countPages(file: Uint8Array): Promise<number | undefined> {
  try {
    const pdf = await openPdf(file)
    const pages = pdf.numPages
    await pdf.loadingTask.destroy()
    return pages
  } catch {
    return undefined
  }
}

async function openPdfPage(pdf: PDFDocumentProxy, number: number): Promise<ScanPage> {
  const page = await pdf.getPage(number)
  const { width, height } = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: SCAN_WIDTH / Math.min(width, height) })
  const { canvas, context } = whiteCanvas(viewport.width, viewport.height)
  const render = { canvasContext: context as never, viewport, canvas: canvas as never }
  await page.render(render).promise
  const scan = scanFrom(canvas, context)
  page.cleanup()
  return scan
}

/** An image is scaled to the size PDFs are read at, up or down. */
async function openPicture(file: Uint8Array): Promise<ScanPage> {
  const image = await loadImage(Buffer.from(file))
  const scale = SCAN_WIDTH / Math.min(image.width, image.height)
  const { canvas, context } = whiteCanvas(image.width * scale, image.height * scale)
  // An image made larger is not blended, so a faint stroke one of its pixels wide keeps its
  // darkness.
  if (scale > 1) context.imageSmoothingEnabled = false
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return scanFrom(canvas, context)
}

function whiteCanvas(width: number, height: number) {
  const canvas = createCanvas(Math.round(width), Math.round(height))
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

function scanFrom({ width, height }: Canvas, context: SKRSContext2D): ScanPage {
  const rgba = context.getImageData(0, 0, width, height).data
  const data = new Uint8Array(width * height)
  for (let index = 0; index < data.length; index++) {
    const [red, green, blue] = [rgba[index * 4]!, rgba[index * 4 + 1]!, rgba[index * 4 + 2]!]
    data[index] = Math.round(0.299 * red + 0.587 * green + 0.114 * blue)
  }
  return { rgba, gray: { width, height, data } }
}

export function pngFrom(image: Gray): Buffer {
  const canvas = createCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  const pixels = context.createImageData(image.width, image.height)
  image.data.forEach((value, index) => {
    pixels.data.set([value, value, value, 255], index * 4)
  })
  context.putImageData(pixels, 0, 0)
  return canvas.toBuffer('image/png')
}
