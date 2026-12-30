import { findMarks } from '../scan/marks'
import type { Gray } from '../scan/pixels'

/** The edge of a box's picture that may hold its printed outline: 3 points, at the 3 pixels a point
 * readScan cuts pictures at. */
const OUTLINE_WIDTH = 9

/** The writing in a picture of the name box, cut close with paper as white,
 * or null when nothing is written. The box's own outline is left out. */
export function cropToWriting(picture: Gray): Gray | null {
  const width = picture.width - 2 * OUTLINE_WIDTH
  const height = picture.height - 2 * OUTLINE_WIDTH
  if (width < 8 || height < 8) return null
  const inner: Gray = { width, height, data: new Uint8Array(width * height) }
  for (let y = 0; y < height; y++) {
    inner.data.set(
      picture.data.subarray(
        (y + OUTLINE_WIDTH) * picture.width + OUTLINE_WIDTH,
        (y + OUTLINE_WIDTH) * picture.width + OUTLINE_WIDTH + width,
      ),
      y * width,
    )
  }
  // Paper is the brightness most of the picture has. Writing is anything an eighth darker: pencil
  // is faint, and this only finds where the writing lies; the model is given the grey picture
  // itself.
  const paper = [...inner.data].sort((a, b) => a - b)[Math.floor(inner.data.length * 0.8)]!
  const level = paper * 0.88
  const strokes = findMarks(inner, value => value < level).filter(blob => {
    const wide = blob.right - blob.left + 1
    const tall = blob.bottom - blob.top + 1
    if (blob.area < 9) return false
    // A sliver of the outline, left by a page that sits slightly off.
    const onEdge =
      blob.left < 3 || blob.top < 3 || blob.right > width - 4 || blob.bottom > height - 4
    return !(onEdge && ((wide > width * 0.4 && tall < 9) || (tall > height * 0.6 && wide < 9)))
  })
  if (!strokes.length) return null
  const left = Math.min(...strokes.map(blob => blob.left))
  const right = Math.max(...strokes.map(blob => blob.right))
  const top = Math.min(...strokes.map(blob => blob.top))
  const bottom = Math.max(...strokes.map(blob => blob.bottom))
  // A tenth of the writing's height around it: the model reads lines cut close.
  const margin = Math.round((bottom - top + 1) * 0.1)
  const wide = right - left + 1 + 2 * margin
  const tall = bottom - top + 1 + 2 * margin
  const data = new Uint8Array(wide * tall).fill(255)
  for (let y = 0; y < tall; y++) {
    for (let x = 0; x < wide; x++) {
      const sx = left - margin + x
      const sy = top - margin + y
      if (sx >= 0 && sy >= 0 && sx < width && sy < height) {
        data[y * wide + x] = Math.min(255, Math.round((inner.data[sy * width + sx]! * 255) / paper))
      }
    }
  }
  return { width: wide, height: tall, data }
}
