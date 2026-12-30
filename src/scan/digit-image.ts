/** A digit as the digit reader takes it. */
import type { Component, Gray } from './pixels'

/** A symbol's ink as MNIST presents digits: fitted into 20x20, strokes about a
 * tenth of the height, white on black in a 28x28 frame, with the centre of
 * weight at pixel 14 across and down, where MNIST's digits have theirs (half
 * a pixel past the frame's middle). `whole` is false when part of the ink
 * fell outside the frame. */
export function normalize(crop: Gray, parts: Component[]): { image: Float32Array; whole: boolean } {
  const left = Math.min(...parts.map(part => part.left))
  const right = Math.max(...parts.map(part => part.right))
  const top = Math.min(...parts.map(part => part.top))
  const bottom = Math.max(...parts.map(part => part.bottom))
  const width = right - left + 1
  const height = bottom - top + 1
  let mask = new Uint8Array(width * height)
  let area = 0
  let edge = 0
  for (const part of parts) {
    for (const index of part.pixels) {
      const x = index % crop.width
      const y = (index - x) / crop.width
      mask[(y - top) * width + (x - left)] = 1
    }
  }
  const at = (source: Uint8Array, x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height ? source[y * width + x]! : 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue
      area++
      if (
        !at(mask, x - 1, y) ||
        !at(mask, x + 1, y) ||
        !at(mask, x, y - 1) ||
        !at(mask, x, y + 1)
      ) {
        edge++
      }
    }
  }
  // Pen strokes are thinner for their height than MNIST's; thicken them to match.
  const factor = 20 / Math.max(width, height)
  const stroke = (2 * area) / Math.max(1, edge)
  for (let grow = Math.round((2.4 / factor - stroke) / 2); grow > 0; grow--) {
    const next = new Uint8Array(mask)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (
          !mask[y * width + x] &&
          (at(mask, x - 1, y) || at(mask, x + 1, y) || at(mask, x, y - 1) || at(mask, x, y + 1))
        ) {
          next[y * width + x] = 1
        }
      }
    }
    mask = next
  }
  // Shrink by averaging, then shift the centre of weight to the middle.
  // Rounded up, so that the last column and row of the marks are in it.
  const cols = Math.max(1, Math.ceil(width * factor))
  const rows = Math.max(1, Math.ceil(height * factor))
  const small = new Float32Array(cols * rows)
  let weight = 0
  let centreX = 0
  let centreY = 0
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      // The columns and rows share out the whole width and height, so none is left over.
      const x0 = Math.floor((x * width) / cols)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / cols))
      const y0 = Math.floor((y * height) / rows)
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / rows))
      let sum = 0
      for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) sum += at(mask, sx, sy)
      const value = sum / ((x1 - x0) * (y1 - y0))
      small[y * cols + x] = value
      weight += value
      centreX += value * x
      centreY += value * y
    }
  }
  // One symbol's centre of weight is near its middle, and it fits the frame. Marks that lie apart,
  // such as an upright with a point beside it, can have theirs far to one side; then part of them
  // falls outside the frame, and the caller is told the image is not whole.
  const image = new Float32Array(784)
  const shiftX = Math.round(14 - centreX / weight)
  const shiftY = Math.round(14 - centreY / weight)
  let whole = true
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const tx = x + shiftX
      const ty = y + shiftY
      if (tx >= 0 && ty >= 0 && tx < 28 && ty < 28) image[ty * 28 + tx] = small[y * cols + x]!
      else if (small[y * cols + x]! > 0) whole = false
    }
  }
  return { image, whole }
}
