/** A gray picture. */

/** An 8-bit grayscale image, 0 black to 255 white, rows top to bottom. */
export interface Gray {
  width: number
  height: number
  data: Uint8Array
}

/** The pixel nearest a fractional position, unblended: a cut takes at least three samples a point
 * from a scan of under three pixels a point, so every pixel of a stroke one pixel wide is taken at
 * its own darkness. Outside the image is white. */
export function brightnessAt(image: Gray, x: number, y: number): number {
  const px = Math.round(x)
  const py = Math.round(y)
  return px < 0 || py < 0 || px >= image.width || py >= image.height
    ? 255
    : image.data[py * image.width + px]!
}

/** Otsu's threshold: the level that best separates ink from paper. Ink is at or below it. */
export function threshold(image: Gray): number {
  const histogram = new Float64Array(256)
  for (const value of image.data) histogram[value]!++
  const total = image.data.length
  let sum = 0
  for (let level = 0; level < 256; level++) sum += level * histogram[level]!
  let below = 0
  let sumBelow = 0
  let best = 0
  let level = 127
  for (let candidate = 0; candidate < 256; candidate++) {
    below += histogram[candidate]!
    if (!below || below === total) continue
    sumBelow += candidate * histogram[candidate]!
    const meanBelow = sumBelow / below
    const meanAbove = (sum - sumBelow) / (total - below)
    const between = below * (total - below) * (meanBelow - meanAbove) ** 2
    if (between > best) {
      best = between
      level = candidate
    }
  }
  return level
}
