/** Opens a scanned file as pictures of its pages. */
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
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

function grayFrom(rgba: Uint8ClampedArray, width: number, height: number): Gray {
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

/** One page of a scanned file, or why that page could not be opened. */
type ScannedPage = { page: ScanPage } | { unopened: string }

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
          scanned = { page: { rgba, gray: grayFrom(rgba, canvas.width, canvas.height) } }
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
  yield { page: { rgba, gray: grayFrom(rgba, canvas.width, canvas.height) } }
}

/** Every page of a scanned file; a page that cannot be opened throws. */
export async function* scanPages(file: Uint8Array): AsyncGenerator<ScanPage> {
  for await (const scanned of scannedPages(file)) {
    if ('unopened' in scanned) throw new Error(scanned.unopened)
    yield scanned.page
  }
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
