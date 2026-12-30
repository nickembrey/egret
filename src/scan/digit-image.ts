/** A digit as the digit reader takes it. */
import { boundsOf, type Mark, placesIn } from './marks'

/** The digit reader takes a picture of 28 by 28, with the symbol fitted into 20 by 20 of it. */
export const IMAGE_SIDE = 28
const SYMBOL_SIDE = 20

/** Where MNIST's digits have their centre of weight, across and down: half a pixel past the middle
 * of the picture. */
const CENTRE = 14

/** How thick MNIST's strokes are in that picture, about a tenth of a digit's height. */
const STROKE = 2.4

/** Values across and down: 1 for ink and 0 for paper, or a share between them. */
interface Shape<Values extends Uint8Array | Float64Array = Uint8Array> {
  width: number
  height: number
  data: Values
}

/** A symbol's ink as MNIST presents digits, white on black. `whole` is false when part of the ink
 * fell outside the picture. */
export function digitImage(
  marks: Mark[],
  cropWidth: number,
): { image: Float32Array; whole: boolean } {
  const shape = shapeOf(marks, cropWidth)
  const factor = SYMBOL_SIDE / Math.max(shape.width, shape.height)
  // Pen strokes are thinner for their height than MNIST's; thicken them to match.
  const missing = Math.round((STROKE / factor - strokeWidth(shape)) / 2)
  let thick = shape
  for (let step = 0; step < missing; step++) thick = thickened(thick)
  // Rounded up, so that the last column and row of the marks are in it.
  const columns = Math.max(1, Math.ceil(shape.width * factor))
  const rows = Math.max(1, Math.ceil(shape.height * factor))
  return centred(shrunk(thick, columns, rows))
}

function shapeOf(marks: Mark[], cropWidth: number): Shape {
  const { left, top, width, height } = boundsOf(marks)
  const data = new Uint8Array(width * height)
  for (const mark of marks) {
    for (const [x, y] of placesIn(mark, cropWidth)) data[(y - top) * width + (x - left)] = 1
  }
  return { width, height, data }
}

const inkAt = ({ width, height, data }: Shape, x: number, y: number): number =>
  x >= 0 && y >= 0 && x < width && y < height ? data[y * width + x]! : 0

/** How many of the four samples beside one are ink. */
const inkBeside = (shape: Shape, x: number, y: number): number =>
  inkAt(shape, x - 1, y) + inkAt(shape, x + 1, y) + inkAt(shape, x, y - 1) + inkAt(shape, x, y + 1)

/** A stroke's area is its length times its width, and its edge about twice its length. */
function strokeWidth(shape: Shape): number {
  let area = 0
  let edge = 0
  for (const [index, ink] of shape.data.entries()) {
    if (!ink) continue
    const x = index % shape.width
    area++
    if (inkBeside(shape, x, (index - x) / shape.width) < 4) edge++
  }
  return (2 * area) / Math.max(1, edge)
}

/** Thicker by one sample on each side, within the same bounds. */
function thickened(shape: Shape): Shape {
  const data = shape.data.map((ink, index) => {
    const x = index % shape.width
    return ink || inkBeside(shape, x, (index - x) / shape.width) ? 1 : 0
  })
  return { ...shape, data }
}

/** Made smaller by averaging. The columns and rows share out the whole width and height, so none is
 * left over. */
function shrunk(shape: Shape, width: number, height: number): Shape<Float64Array> {
  const data = new Float64Array(width * height)
  for (let y = 0; y < height; y++) {
    const [top, bottom] = share(y, height, shape.height)
    for (let x = 0; x < width; x++) {
      const [left, right] = share(x, width, shape.width)
      let sum = 0
      for (let sy = top; sy < bottom; sy++) {
        for (let sx = left; sx < right; sx++) sum += inkAt(shape, sx, sy)
      }
      data[y * width + x] = sum / ((right - left) * (bottom - top))
    }
  }
  return { width, height, data }
}

/** Where part `index` of `parts` begins and ends in a length of `whole`: one at least. */
function share(index: number, parts: number, whole: number): [from: number, to: number] {
  const from = Math.floor((index * whole) / parts)
  return [from, Math.max(from + 1, Math.floor(((index + 1) * whole) / parts))]
}

/** Shifted so that the centre of weight is where the reader expects it. One symbol's centre is near
 * its middle, and it fits the picture. Marks that lie apart, such as an upright with a point beside
 * it, can have theirs far to one side; then part of them falls outside. */
function centred({ width, height, data }: Shape<Float64Array>) {
  let weight = 0
  let acrossSum = 0
  let downSum = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = data[y * width + x]!
      weight += value
      acrossSum += value * x
      downSum += value * y
    }
  }
  const right = Math.round(CENTRE - acrossSum / weight)
  const down = Math.round(CENTRE - downSum / weight)
  const image = new Float32Array(IMAGE_SIDE * IMAGE_SIDE)
  let whole = true
  for (const [index, value] of data.entries()) {
    const x = (index % width) + right
    const y = Math.floor(index / width) + down
    if (x >= 0 && y >= 0 && x < IMAGE_SIDE && y < IMAGE_SIDE) image[y * IMAGE_SIDE + x] = value
    else if (value > 0) whole = false
  }
  return { image, whole }
}
