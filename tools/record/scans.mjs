/** Fills in printed papers and makes scans of them, good and bad. The handwriting is a font, so
 * this says nothing of how well Egret reads people; it says whether two versions of Egret read the
 * same marks the same way. */
import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { dice } from './dice.mjs'

const packageFolder = name =>
  dirname(createRequire(import.meta.url).resolve(`${name}/package.json`))
GlobalFonts.registerFromPath(
  join(packageFolder('@fontsource/caveat'), 'files/caveat-latin-400-normal.woff2'),
  'Hand',
)
GlobalFonts.registerFromPath(join(packageFolder('dejavu-fonts-ttf'), 'ttf/DejaVuSans.ttf'), 'Print')

/** Pixels for each point of the paper: about 200 to an inch, as an ordinary scanner makes them. */
const SCALE = 200 / 72

/** The pages of a PDF, each as a canvas. */
export async function pagesOf(pdf) {
  const document = await getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise
  const pages = []
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number)
    const viewport = page.getViewport({ scale: SCALE })
    const canvas = blankPage(viewport.width, viewport.height)
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
    pages.push(canvas)
  }
  return pages
}

export function blankPage(width = 612 * SCALE, height = 792 * SCALE) {
  const canvas = createCanvas(Math.round(width), Math.round(height))
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

/** Writes into the boxes of a page. `says` gives what goes in a box: text for a name or a number,
 * true for a tick. */
export function fillIn(
  canvas,
  boxes,
  says,
  { ink = '#23304f', size = 26, shift = 0, font = 'Hand' } = {},
) {
  const pen = canvas.getContext('2d')
  pen.save()
  pen.scale(SCALE, SCALE)
  Object.assign(pen, {
    fillStyle: ink,
    strokeStyle: ink,
    lineWidth: 1.6,
    textAlign: 'center',
    textBaseline: 'middle',
    font: `${size}px ${font}`,
  })
  for (const box of boxes) {
    const said = says(box)
    const [x, y, width, height] = box.rect
    if (typeof said === 'string') pen.fillText(said, x + width / 2 + shift, y + height / 2)
    if (said === true) cross(pen, x, y, width, height)
  }
  pen.restore()
}

function cross(pen, x, y, width, height) {
  pen.beginPath()
  pen.moveTo(x + 2, y + 2)
  pen.lineTo(x + width - 2, y + height - 1)
  pen.moveTo(x + width - 1, y + 2)
  pen.lineTo(x + 2, y + height - 2)
  pen.stroke()
}

/** The page as a crooked scan: turned by `degrees`, made `size` times as large, moved, and on a
 * page of its own. */
export function crooked(page, { degrees = 0, size = 1, across = 0, down = 0 }) {
  const sideways = degrees % 180 === 90
  const [width, height] = sideways ? [page.height, page.width] : [page.width, page.height]
  const canvas = blankPage(width * size, height * size)
  const pen = canvas.getContext('2d')
  pen.translate(canvas.width / 2 + across, canvas.height / 2 + down)
  pen.rotate((degrees * Math.PI) / 180)
  pen.scale(size, size)
  pen.drawImage(page, -page.width / 2, -page.height / 2)
  return canvas
}

/** The page as a poor scanner makes it: `paper` is the grey of white paper, and `grain` how much
 * each dot strays. */
export function poor(page, { paper = 235, grain = 14, seed = 1 }) {
  const roll = dice(seed)
  const { width, height } = page
  const { data } = page.getContext('2d').getImageData(0, 0, width, height)
  for (let at = 0; at < data.length; at += 4) {
    const grey = (data[at] / 255) * paper + roll(2 * grain + 1) - grain
    data[at] = data[at + 1] = data[at + 2] = Math.max(0, Math.min(255, Math.round(grey)))
  }
  const canvas = createCanvas(width, height)
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0)
  return canvas
}

/** The page with white over a part of it, in points of the paper, as when a corner is folded or a
 * line is covered. */
export function covered(page, x, y, width, height) {
  const canvas = crooked(page, {})
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(x * SCALE, y * SCALE, width * SCALE, height * SCALE)
  return canvas
}
