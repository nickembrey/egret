/** The marks in a picture, and what can be said of their shape. */
import type { Gray } from './pixels'

/** A group of dark pixels that touch, sideways, up, down or diagonally. `pixels` are their places
 * in the picture's data. */
export interface Mark extends Bounds {
  area: number
  pixels: number[]
}

/** The first and last columns and rows that something reaches, and how many those are. */
export interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

/** How far a mark reaches across or down, in samples. */
export const longestSide = (mark: Mark): number => Math.max(mark.width, mark.height)

export function findMarks(image: Gray, isInk: (value: number) => boolean): Mark[] {
  const { width, data } = image
  const seen = new Uint8Array(data.length)
  const marks: Mark[] = []
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || !isInk(data[start]!)) continue
    marks.push(markOf(pixelsJoinedTo(start, image, isInk, seen), width))
  }
  return marks
}

/** The dark pixels reached from `start` through others, which are noted in `seen`. */
function pixelsJoinedTo(
  start: number,
  { width, height, data }: Gray,
  isInk: (value: number) => boolean,
  seen: Uint8Array,
): number[] {
  const pixels: number[] = []
  const stack = [start]
  seen[start] = 1
  while (stack.length) {
    const index = stack.pop()!
    const x = index % width
    const y = (index - x) / width
    pixels.push(index)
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
  return pixels
}

function markOf(pixels: number[], imageWidth: number): Mark {
  let [left, top, right, bottom] = [Infinity, Infinity, 0, 0]
  for (const index of pixels) {
    const x = index % imageWidth
    const y = (index - x) / imageWidth
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  return { ...boundsFrom(left, top, right, bottom), area: pixels.length, pixels }
}

const boundsFrom = (left: number, top: number, right: number, bottom: number): Bounds => ({
  left,
  top,
  right,
  bottom,
  width: right - left + 1,
  height: bottom - top + 1,
})

/** What several marks reach together. */
export const boundsOf = (marks: Mark[]): Bounds =>
  boundsFrom(
    Math.min(...marks.map(mark => mark.left)),
    Math.min(...marks.map(mark => mark.top)),
    Math.max(...marks.map(mark => mark.right)),
    Math.max(...marks.map(mark => mark.bottom)),
  )

/** The places of a mark's pixels, across and down. */
export const placesIn = (mark: Mark, imageWidth: number) =>
  mark.pixels.map(index => [index % imageWidth, Math.floor(index / imageWidth)] as const)

/** The farthest that two strokes of one symbol lie apart, in samples: a point is three samples of
 * paper between them, measured straight across. */
const ONE_SYMBOL = 4

/** Whether some of a cell's marks lie more than a point from all the others. */
export function marksFarApart(marks: Mark[], imageWidth: number): boolean {
  const places = marks.map(mark => placesIn(mark, imageWidth))
  const close = (one: number, other: number) =>
    places[one]!.some(([ax, ay]) =>
      places[other]!.some(([bx, by]) => Math.hypot(ax - bx, ay - by) <= ONE_SYMBOL),
    )
  const joined = new Set([0])
  // What is added to a set while it is gone through is gone through too.
  for (const from of joined) {
    for (const other of marks.keys()) {
      if (!joined.has(other) && close(from, other)) joined.add(other)
    }
  }
  return joined.size < marks.length
}

/** Whether marks enclose some paper: a loop, as a zero or a six has. */
export function hasHole(marks: Mark[], imageWidth: number): boolean {
  // One row and column of paper is left around the marks, so that all of it outside them is joined.
  const { left, top, width: across, height: down } = boundsOf(marks)
  const width = across + 2
  const height = down + 2
  const filled = new Uint8Array(width * height)
  for (const mark of marks) {
    for (const [x, y] of placesIn(mark, imageWidth)) {
      filled[(y - top + 1) * width + (x - left + 1)] = 1
    }
  }
  // Paper reached from the corner is outside; any other paper is enclosed.
  fillFromCorner(filled, width, height)
  return filled.includes(0)
}

function fillFromCorner(filled: Uint8Array, width: number, height: number): void {
  const stack = [0]
  filled[0] = 1
  while (stack.length) {
    const index = stack.pop()!
    const x = index % width
    const y = (index - x) / width
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ] as const) {
      const next = ny * width + nx
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || filled[next]) continue
      filled[next] = 1
      stack.push(next)
    }
  }
}
