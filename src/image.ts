/** An 8-bit grayscale image, 0 black to 255 white, rows top to bottom. */
export interface Gray {
  width: number
  height: number
  data: Uint8Array
}
export type Point = readonly [x: number, y: number]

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

/** Solves A x = b by elimination with pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length
  for (let column = 0; column < n; column++) {
    let pivot = column
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(a[row]![column]!) > Math.abs(a[pivot]![column]!)) pivot = row
    }
    if (Math.abs(a[pivot]![column]!) < 1e-9) {
      throw new Error('the page marks do not form a usable shape')
    }
    ;[a[column], a[pivot]] = [a[pivot]!, a[column]!]
    ;[b[column], b[pivot]] = [b[pivot]!, b[column]!]
    for (let row = column + 1; row < n; row++) {
      const factor = a[row]![column]! / a[column]![column]!
      for (let k = column; k < n; k++) a[row]![k]! -= factor * a[column]![k]!
      b[row]! -= factor * b[column]!
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row]!
    for (let k = row + 1; k < n; k++) sum -= a[row]![k]! * x[k]!
    x[row] = sum / a[row]![row]!
  }
  return x
}

/** A map from positions on the printed page to positions in a scan. */
export type Projection = (point: Point) => Point

/** The projection that carries four page positions onto four scan positions,
 * allowing for a page that was scanned shifted, turned, scaled or slightly skewed. */
export function projection(from: readonly Point[], to: readonly Point[]): Projection {
  if (from.length !== 4 || to.length !== 4) throw new Error('a projection needs four points')
  const a: number[][] = []
  const b: number[] = []
  from.forEach(([x, y], index) => {
    const [u, v] = to[index]!
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  })
  const h = solve(a, b)
  return ([x, y]) => {
    const w = h[6]! * x + h[7]! * y + 1
    return [(h[0]! * x + h[1]! * y + h[2]!) / w, (h[3]! * x + h[4]! * y + h[5]!) / w]
  }
}

/** The projection through three points: shift, turn, scale and shear. */
export function affine(from: readonly Point[], to: readonly Point[]): Projection {
  const [p0, p1, p2] = from as [Point, Point, Point]
  const a = [
    [p0[0], p0[1], 1],
    [p1[0], p1[1], 1],
    [p2[0], p2[1], 1],
  ]
  const xs = solve(
    a.map(row => [...row]),
    to.map(point => point[0]),
  )
  const ys = solve(
    a.map(row => [...row]),
    to.map(point => point[1]),
  )
  return ([x, y]) => [xs[0]! * x + xs[1]! * y + xs[2]!, ys[0]! * x + ys[1]! * y + ys[2]!]
}

/** Cuts a rectangle of the printed page out of a scan, straightened, at `scale` pixels per point.
 */
export function cut(
  scan: Gray,
  project: Projection,
  rect: readonly [number, number, number, number],
  scale: number,
): Gray {
  const width = Math.round(rect[2] * scale)
  const height = Math.round(rect[3] * scale)
  const data = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = project([rect[0] + (x + 0.5) / scale, rect[1] + (y + 0.5) / scale])
      data[y * width + x] = sample(scan, u - 0.5, v - 0.5)
    }
  }
  return { width, height, data }
}
