/** A gray picture, and the marks in it. */

/** An 8-bit grayscale image, 0 black to 255 white, rows top to bottom. */
export interface Gray {
  width: number
  height: number
  data: Uint8Array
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

export interface Component {
  left: number
  top: number
  right: number
  bottom: number
  area: number
  sumX: number
  sumY: number
  pixels: number[]
}

/** Connected groups of dark pixels (touching sideways, up, down or diagonally). */
export function components(image: Gray, isInk: (value: number) => boolean): Component[] {
  const { width, height, data } = image
  const seen = new Uint8Array(width * height)
  const found: Component[] = []
  const stack: number[] = []
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || !isInk(data[start]!)) continue
    const component: Component = {
      left: width,
      top: height,
      right: 0,
      bottom: 0,
      area: 0,
      sumX: 0,
      sumY: 0,
      pixels: [],
    }
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const index = stack.pop()!
      const x = index % width
      const y = (index - x) / width
      component.pixels.push(index)
      component.area++
      component.sumX += x
      component.sumY += y
      if (x < component.left) component.left = x
      if (x > component.right) component.right = x
      if (y < component.top) component.top = y
      if (y > component.bottom) component.bottom = y
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const next = ny * width + nx
          if (!seen[next] && isInk(data[next]!)) {
            seen[next] = 1
            stack.push(next)
          }
        }
      }
    }
    found.push(component)
  }
  return found
}

/** The pixel nearest a fractional position, unblended: a cut takes at least three samples a point
 * from a scan of under three pixels a point, so every pixel of a stroke one pixel wide is taken at
 * its own darkness. Outside the image is white. */
export function sample(image: Gray, x: number, y: number): number {
  const px = Math.round(x)
  const py = Math.round(y)
  return px < 0 || py < 0 || px >= image.width || py >= image.height
    ? 255
    : image.data[py * image.width + px]!
}
