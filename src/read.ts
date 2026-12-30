import { readDigit } from './digits'
import { components, cut, type Component, type Gray, type Point, type Projection } from './image'

/** What was read in an answer box. `confidence` is that of the least certain
 * digit, 0 to 1; a number is sure when it reaches SURE (digits.ts). */
export interface Reading {
  state: 'read' | 'blank' | 'unclear'
  text: string
  confidence: number
  /** For a number that was read: one row for each digit of `text`, in order,
   * giving for the digits 0 to 9 the greatest chance any network gave it. */
  seen?: number[][]
}

/** Ink is clearly darker than paper: below this share of the paper's brightness. */
const DARK = 0.72
/** Pencil can be only a little darker than paper: strokes are followed up to
 * this share of the paper's brightness. */
const FAINT = 0.88
/** Below this share of the paper's brightness a mark may be writing; lighter
 * than this is not seen at all (a faint mark can go unseen). */
const TRACE = 0.92

/** The brightness most of an image has, which is its paper's. */
function paperOf(image: Gray): number {
  const sample: number[] = []
  for (let index = 0; index < image.data.length; index += 17) sample.push(image.data[index]!)
  sample.sort((a, b) => a - b)
  return sample[Math.floor(sample.length * 0.8)] ?? 255
}

/** The brightness below which a pixel is clearly ink: well darker than the page's paper. */
export function inkLevel(page: Gray): number {
  return paperOf(page) * DARK
}

/** The brightness below which a pixel may be a trace of writing, on a page whose ink level is
 * `level`. */
export function traceLevel(level: number): number {
  return (level * TRACE) / DARK
}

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

/** The ink in the cut-out of a number box: its blobs, left to right, at a
 * level set by the writing's own darkness, without specks. `missed` says
 * that some trace darker than paper was left out of them; `edge` that a thin
 * line against a side, the top or the bottom was, which may be writing. `level` is
 * the page's ink level. */
/** How far a mark reaches across or down, in samples. */
const extent = (blob: Component) => Math.max(blob.right - blob.left, blob.bottom - blob.top) + 1

export function inkOf(
  crop: Gray,
  level: number,
): { blobs: Component[]; missed: boolean; edge: boolean } {
  // The cut-out starts three points inside the printed outline, which a scan places to within about
  // a third of a point, so no part of the outline is in it: every mark in it is writing or a speck.
  const marks = (image: Gray, below: number) =>
    components(image, value => value < below).filter(blob => blob.area >= 9)

  // Paper is this cell's own, so that a shadow is not writing; where most of the cell is dark, the
  // page's.
  const own = paperOf(crop)
  const paper = own > level ? own : level / DARK
  const faint = paper * FAINT
  const trace = paper * TRACE
  // Ink counts from the page's level for a pen. For pencil it counts from nearer the paper: two
  // thirds of the way from the darkness of the strokes themselves, so that a stroke's lighter
  // stretches stay part of it.
  const pale = marks(crop, faint)
  let ink = level
  if (pale.length) {
    const shades = pale
      .flatMap(blob => blob.pixels.map(index => crop.data[index]!))
      .sort((a, b) => a - b)
    const stroke = shades[Math.floor(shades.length * 0.1)]!
    ink = Math.min(faint, Math.max(level, stroke + 0.65 * (paper - stroke)))
  }
  // A thin upright line right against the left or right side, or a thin line along the top or the
  // bottom, may be part of the answer or may be a stray stroke: it is kept out of the reading, and
  // the reading is not trusted. Read as writing, the first is a 1 that nobody wrote; read with a
  // digit under it, the second can make a 1 a 7.
  const against = (blob: Component) => {
    const width = blob.right - blob.left + 1
    const height = blob.bottom - blob.top + 1
    return (
      ((blob.left < 3 || blob.right > crop.width - 4) &&
        width < 9 &&
        height >= 12 &&
        height > 2.2 * width) ||
      ((blob.top < 3 || blob.bottom > crop.height - 4) && height < 9 && width > 2.2 * height)
    )
  }
  const all = marks(crop, ink)
  const blobs = all.filter(blob => !against(blob)).sort((a, b) => a.left - b.left)

  // Every mark down to the faintest seen must be what was read. A mark not touching what was read,
  // however close, was not read. A mark touching it may be its soft edge, which on a scan reaches a
  // scan pixel and a sample from the stroke (two samples, under a point); ink of it further out
  // than that is a pale stretch of the stroke that the reading left out. Either, half a point
  // across or more, was not read.
  const taken = new Uint8Array(crop.width * crop.height)
  for (const blob of all) for (const index of blob.pixels) taken[index] = 1
  let near = taken
  for (let pass = 0; pass < 2; pass++) {
    const wider = near.slice()
    near.forEach((on, index) => {
      if (!on) return
      const x = index % crop.width
      const y = (index - x) / crop.width
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx >= 0 && y + dy >= 0 && x + dx < crop.width && y + dy < crop.height) {
            wider[(y + dy) * crop.width + x + dx] = 1
          }
        }
      }
    })
    near = wider
  }
  const unread = components(crop, value => value <= trace)
    .flatMap(blob => {
      if (!blob.pixels.some(index => taken[index])) return [blob]
      const beyond: Gray = {
        width: crop.width,
        height: crop.height,
        data: new Uint8Array(crop.width * crop.height).fill(255),
      }
      for (const index of blob.pixels) if (!near[index]) beyond.data[index] = 0
      return components(beyond, value => value === 0)
    })
    .filter(blob => extent(blob) >= 2)
  const missed = unread.length > 0
  return { blobs, missed, edge: blobs.length < all.length }
}

/** Reads a handwritten number from its row of cells, one character to a cell:
 * digits, with an optional minus sign before them and a decimal point between
 * them. `level` is the page's ink level. Because each cell holds one
 * character, nothing has to be cut apart. The number is `unclear`, for the
 * instructor to look at, when a cell's reading left out some faint writing or
 * a line against its side, when an empty cell lies between written ones, or
 * when a dash or a dot is not where a minus sign or a decimal point belongs. */
/** Whether some of a cell's marks lie more than a point (three samples of paper, measured straight
 * across) from all the others. */
function apart(crop: Gray, blobs: Component[]): boolean {
  const places = blobs.map(blob =>
    blob.pixels.map(index => [index % crop.width, Math.floor(index / crop.width)] as const),
  )
  const close = (a: number, b: number) =>
    places[a]!.some(([ax, ay]) => places[b]!.some(([bx, by]) => Math.hypot(ax - bx, ay - by) <= 4))
  const joined = new Set([0])
  const queue = [0]
  while (queue.length) {
    const from = queue.pop()!
    blobs.forEach((_blob, other) => {
      if (!joined.has(other) && close(from, other)) {
        joined.add(other)
        queue.push(other)
      }
    })
  }
  return joined.size < blobs.length
}

/** Whether marks enclose some paper: a loop, as a zero or a six has. */
function holed(crop: Gray, blobs: Component[]): boolean {
  const left = Math.min(...blobs.map(blob => blob.left)) - 1
  const top = Math.min(...blobs.map(blob => blob.top)) - 1
  const width = Math.max(...blobs.map(blob => blob.right)) - left + 2
  const height = Math.max(...blobs.map(blob => blob.bottom)) - top + 2
  const ink = new Uint8Array(width * height)
  const outside = new Uint8Array(width * height)
  const stack = [0]
  for (const blob of blobs) {
    for (const pixel of blob.pixels) {
      ink[(((pixel / crop.width) | 0) - top) * width + ((pixel % crop.width) - left)] = 1
    }
  }
  // Paper reached from the edge of the marks' box is outside; any other paper is enclosed.
  outside[0] = 1
  while (stack.length) {
    const at = stack.pop()!
    const x = at % width
    const y = (at - x) / width
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ] as const) {
      const next = ny * width + nx
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && !ink[next] && !outside[next]) {
        outside[next] = 1
        stack.push(next)
      }
    }
  }
  return outside.some((value, index) => !value && !ink[index])
}

function readCells(cells: Gray[], level: number): Reading {
  return readCellsOf(cells, level).reading
}

/** readCells, with each cell's pixels that were read as part of the number. */
function readCellsOf(cells: Gray[], level: number): { reading: Reading; used: Uint8Array[] } {
  const used = cells.map(crop => new Uint8Array(crop.width * crop.height))
  let text = ''
  let confidence = 1
  let clear = true
  let gap = false
  const seen: number[][] = []
  for (const [index, crop] of cells.entries()) {
    const { blobs, missed, edge } = inkOf(crop, level)
    for (const blob of blobs) for (const pixel of blob.pixels) used[index]![pixel] = 1
    if (missed || edge) clear = false
    if (!blobs.length) {
      if (text) gap = true
      continue
    }
    // Something is written after an empty cell.
    if (gap) clear = false
    const width =
      Math.max(...blobs.map(blob => blob.right)) - Math.min(...blobs.map(blob => blob.left)) + 1
    const top = Math.min(...blobs.map(blob => blob.top))
    const height = Math.max(...blobs.map(blob => blob.bottom)) - top + 1
    if (height < 0.25 * crop.height && width > 2 * height) {
      // A minus sign comes first, at about the middle of its cell.
      if (text || top + height / 2 < 0.25 * crop.height || top + height / 2 > 0.75 * crop.height) {
        clear = false
      }
      text += '-'
    } else if (height < 0.15 * crop.height && width < 0.15 * crop.height && !holed(crop, blobs)) {
      // A mark this small with no hole is a decimal point when it is about as wide as tall and sits
      // low in its cell; any other such mark is too small to be read, and the number waits. A small
      // loop is a digit, read below.
      if (height >= 2 * width || width >= 2 * height || top + height / 2 < 0.5 * crop.height) {
        clear = false
      }
      text += '.'
    } else {
      // A symbol the networks were shown only part of, or find likelier to be no one digit, is not
      // trusted. Nor is one made of marks lying more than a point apart, such as a digit with a
      // point beside it or a dash under it: the strokes of one digit touch or nearly do, and the
      // networks are shown all a cell's marks as one symbol.
      const { image, whole } = normalize(crop, blobs)
      const reading = readDigit(image)
      if (!whole || !reading.single || apart(crop, blobs)) clear = false
      // The networks are shown a symbol without its size or place. A mark under a third of the
      // cell's read height, or wider than one and a half times its height, is not shaped as a digit
      // is written here: it may be a slanted minus sign or a large point, and the number waits.
      if (height < crop.height / 3 || width > 1.5 * height) clear = false
      text += String(reading.digit)
      seen.push(reading.seen)
      confidence = Math.min(confidence, reading.confidence)
    }
  }
  if (!text) {
    return {
      used,
      reading: clear
        ? { state: 'blank', text: '', confidence: 1 }
        : { state: 'unclear', text: '', confidence: 0 },
    }
  }
  // A minus sign or a decimal point is told from a small digit or a speck less surely than a digit
  // from another, so a number written with either always waits for the instructor.
  if (!clear || !/^\d+$/.test(text)) {
    return { used, reading: { state: 'unclear', text, confidence: Math.min(confidence, 0.5) } }
  }
  // Kept to six places: enough to compare with SEEN, small enough to store with every box.
  return {
    used,
    reading: {
      state: 'read',
      text,
      confidence,
      seen: seen.map(row => row.map(chance => Math.round(chance * 1e6) / 1e6)),
    },
  }
}

/** How far beyond a row's printed outlines, in points, the row is looked at for marks. */
export const ROW_MARGIN = 2

/** Reads the number written in a row of cells on a scanned page. Each cell's
 * inside, cut a little in from its printed outline, is read; the rest of the
 * row is looked at too, with the printed outlines left out, and ink lying
 * wholly outside every cell's inside, such as a decimal point written on or
 * beside the line between two cells, makes the number `unclear`. `cells` are
 * the cells' places on the printed page, left to right, and `project` maps
 * them onto the scan. */
export function readRow(
  page: Gray,
  project: Projection,
  cells: ReadonlyArray<readonly [number, number, number, number]>,
  level: number,
): Reading {
  const SCALE = 3
  const inner = cells.map(([x, y, width, height]) => [x + 3, y + 3, width - 6, height - 6] as const)
  const crops = inner.map(rect => cut(page, project, rect, SCALE))
  const { reading, used } = readCellsOf(crops, level)
  // The row's band, at the same 3 pixels a point.
  const left = cells[0]![0] - ROW_MARGIN
  const top = Math.min(...cells.map(cell => cell[1])) - ROW_MARGIN
  const right = Math.max(...cells.map(([x, , width]) => x + width)) + ROW_MARGIN
  const bottom = Math.max(...cells.map(([, y, , height]) => y + height)) + ROW_MARGIN
  const band = cut(page, project, [left, top, right - left, bottom - top], SCALE)
  const at = (index: number): Point => [
    left + ((index % band.width) + 0.5) / SCALE,
    top + (Math.floor(index / band.width) + 0.5) / SCALE,
  ]
  // How far a point lies from the nearest printed line of the cells around it.
  const segment = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) =>
    Math.hypot(px - Math.min(Math.max(px, x0), x1), py - Math.min(Math.max(py, y0), y1))
  const fromLine = ([px, py]: Point) =>
    Math.min(
      ...cells.flatMap(([x, y, width, height]) => [
        segment(px, py, x, y, x + width, y),
        segment(px, py, x, y + height, x + width, y + height),
        segment(px, py, x, y, x, y + height),
        segment(px, py, x + width, y, x + width, y + height),
      ]),
    )
  // Whether a sample of the band lies inside a cell's read part, where the cell's own reading
  // answers for it.
  const inside = (index: number) => {
    const [px, py] = at(index)
    return inner.some(
      ([x, y, width, height]) => px >= x && py >= y && px < x + width && py < y + height,
    )
  }
  // A mark any part of which lies outside those makes the number wait, apart from the printed
  // lines: the line, 0.85 of a point either side of where it should be (it is half a point wide
  // each side, and a scan places it to within about a third of a point) and one scan pixel more,
  // since a cut takes each sample unblended from the nearest scan pixel, and its pale blur a
  // quarter point further. Such a mark of two samples or more across, about half a point and
  // measured whole, is writing the cells did not read alone: a point beside or against a line, a
  // stroke in a cell's margin, a point lying across the edge of a cell's read part, or a digit that
  // reaches into the margin (a mark that is small, or close to a printed line, can go unseen).
  const faint = (level * FAINT) / DARK
  const pixel = scanPixel(project, cells[0]!)
  const writing: Gray = {
    width: band.width,
    height: band.height,
    data: band.data.map((value, index) => {
      if (value > traceLevel(level)) return 255
      const off = fromLine(at(index))
      return off < 0.85 + pixel || (off < 1.1 + pixel && value >= faint) ? 255 : 0
    }),
  }
  const unread = components(writing, value => value === 0).some(
    blob => extent(blob) >= 2 && !blob.pixels.every(inside),
  )
  return unread && reading.state !== 'unclear'
    ? { state: 'unclear', text: reading.text, confidence: Math.min(reading.confidence, 0.5) }
    : reading
}

/** The size of one of the scan's pixels, in points of the printed page, near a box. */
function scanPixel(project: Projection, [x, y]: readonly [number, number, number, number]): number {
  const [x0, y0] = project([x, y])
  const [x1, y1] = project([x + 10, y])
  return 10 / Math.hypot(x1 - x0, y1 - y0)
}

/** Reads a question's tick boxes on a scanned page. Each box is looked at
 * from a point and one scan pixel inside its printed outline: the outline is
 * half a point wide each side, its blur on a scan reaches about half a point
 * further, a cut takes each sample unblended from the nearest scan pixel, and
 * the blur reaches a quarter point more where the scan sits slightly off
 * (a mark close to a printed line can go unseen).
 * A box marked in ink, over 6 percent of it, is ticked. One ticked box is an
 * answer, and so are several, their places given in order with commas (more
 * than one is graded as wrong); boxes with no mark of half a
 * point or more are blank; a smaller or fainter mark in any box makes the
 * reading unclear. */
export function readTickBoxes(
  page: Gray,
  project: Projection,
  boxes: ReadonlyArray<readonly [number, number, number, number]>,
  level: number,
): Reading {
  const SCALE = 4
  const INSET = 1 + scanPixel(project, boxes[0]!)
  const trace = traceLevel(level)
  const looks = boxes.map(([x, y, width, height]) => {
    const crop = cut(
      page,
      project,
      [x + INSET, y + INSET, width - 2 * INSET, height - 2 * INSET],
      SCALE,
    )
    // A mark lying wholly in the cut-out's outermost quarter point, along one side, is the
    // outline's blur on a scan that sits slightly off; anything reaching further in is looked at.
    // Half a point is two samples here.
    const edge = (blob: Component) =>
      blob.bottom === 0 ||
      blob.top === crop.height - 1 ||
      blob.right === 0 ||
      blob.left === crop.width - 1
    // Ink counts only in marks of that size, so specks do not add up to a tick.
    const dark = components(crop, value => value < level)
      .filter(blob => extent(blob) >= 2)
      .reduce((sum, blob) => sum + blob.area, 0)
    return {
      ink: dark / crop.data.length,
      mark: components(crop, value => value <= trace).some(
        blob => !edge(blob) && extent(blob) >= 2,
      ),
    }
  })
  const marked = looks.flatMap((look, index) => (look.ink >= 0.06 ? [index] : []))
  const doubtful = looks.some(look => look.ink < 0.06 && look.mark)
  if (!marked.length && !doubtful) return { state: 'blank', text: '', confidence: 1 }
  if (doubtful) return { state: 'unclear', text: marked.join(','), confidence: 0.5 }
  return { state: 'read', text: marked.join(','), confidence: 1 }
}
