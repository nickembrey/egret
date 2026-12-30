/** From a place on the paper to its place in a scan. */
import { type Gray, brightnessAt } from './pixels'

export type Point = readonly [x: number, y: number]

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
export function projectionFrom(from: readonly Point[], to: readonly Point[]): Projection {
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
export function affineFrom(from: readonly Point[], to: readonly Point[]): Projection {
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
export function cutPicture(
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
      data[y * width + x] = brightnessAt(scan, u - 0.5, v - 0.5)
    }
  }
  return { width, height, data }
}
