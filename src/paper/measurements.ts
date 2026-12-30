/** Where everything on a page is, in PDF points. */

/** US Letter in PDF points. Everything a scan is read by is placed from these. */
export const PAGE = { width: 612, height: 792 } as const

/** Four solid squares, one per corner, that a scan is straightened by. */
export const CORNER_MARK_SIZE = 12

export const CORNER_MARKS: ReadonlyArray<readonly [number, number]> = [
  [27, 27],
  [573, 27],
  [27, 753],
  [573, 753],
]

/** The page's code, top right: which printing, which paper, which page. */
export const QR = { x: 499, y: 27, size: 60, quietModules: 3 } as const

export const NAME_BOX: Rect = [92, 56, 250, 34]

/** Where a page's text lies, in points: between LEFT and RIGHT, down to BOTTOM. */
export const LEFT = 54

export const RIGHT = 558

export const BOTTOM = 730

export const TEXT_WIDTH = RIGHT - LEFT

export const TOP = 100

export const TEXT_SIZE = 10.5

export const CODE_SIZE = 9

export const CODE_LINE_HEIGHT = 11.6

export const CELL_SIZE = [24, 34] as const

export const CELL_GAP = 4

export type Rect = [x: number, y: number, width: number, height: number]

/** A printed outline in which something is written by hand: the place for a name, one cell of a
 * number, or one tick box. A question has as many boxes as it has cells or choices, all under its
 * `key`, and `option` numbers them from 0, from the left or from the top. */
export interface Box {
  page: number
  key: string
  kind: 'name' | 'numeric' | 'choice'
  rect: Rect
  option?: number
}

export interface PaperLayout {
  pages: number
  boxes: Box[]
}
