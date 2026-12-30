/** Finds the QR code on a scanned page. */
import { type Canvas, createCanvas } from '@napi-rs/canvas'
import jsQR, { type QRCode } from 'jsqr'
import type { ScanPage } from './open-scan'
import type { Point } from './projection'

/** The centres of a code's three large squares: top left, top right and bottom left. */
export type CodeSquares = [topLeft: Point, topRight: Point, bottomLeft: Point]

interface FoundCode {
  text: string
  squares: CodeSquares
}

/** The reader can miss a code whose squares fall badly on the pixel grid, so a page it misses is
 * tried again at these sizes. */
const OTHER_SIZES = [0.8, 1.25, 0.62, 0.9]

export function findCode({ gray, rgba }: ScanPage): FoundCode | null {
  const { width, height } = gray
  const direct = jsQR(rgba, width, height)
  if (direct) return foundCode(direct, spot => spot)
  const page = createCanvas(width, height)
  const context = page.getContext('2d')
  const pixels = context.createImageData(width, height)
  pixels.data.set(rgba)
  context.putImageData(pixels, 0, 0)
  for (const factor of OTHER_SIZES) {
    const found = findCodeAtSize(page, Math.round(width * factor), Math.round(height * factor))
    if (found) return found
  }
  return null
}

function findCodeAtSize(page: Canvas, width: number, height: number): FoundCode | null {
  const resized = createCanvas(width, height)
  const context = resized.getContext('2d')
  context.drawImage(page, 0, 0, width, height)
  const code = jsQR(context.getImageData(0, 0, width, height).data, width, height)
  return (
    code &&
    foundCode(code, ({ x, y }) => ({ x: (x * page.width) / width, y: (y * page.height) / height }))
  )
}

type Spot = { x: number; y: number }

/** `onScan` maps a place in the picture the code was found in to its place on the scan. */
function foundCode({ data, location }: QRCode, onScan: (spot: Spot) => Spot): FoundCode {
  const centre = (spot: Spot): Point => {
    const { x, y } = onScan(spot)
    return [x, y]
  }
  return {
    text: data,
    squares: [
      centre(location.topLeftFinderPattern),
      centre(location.topRightFinderPattern),
      centre(location.bottomLeftFinderPattern),
    ],
  }
}
