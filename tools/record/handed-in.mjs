/** Papers as students hand them in: the printed pages of a printing, filled in. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fillIn, pagesOf } from './scans.mjs'
import { zipSync } from 'fflate'

/** The pages of a printing with the boxes on each: [{ paper, page, boxes, canvas }]. */
export async function printedPages(data, code) {
  const folder = join(data, 'printings', code)
  const { papers } = JSON.parse(await readFile(join(folder, 'printing.json'), 'utf8'))
  const canvases = await pagesOf(await readFile(join(folder, 'papers.pdf')))
  // A blank back, which two-sided printing adds, is on no paper's list of pages.
  const sides = papers.flatMap(({ number, layout }) => {
    const backs =
      canvases.length > papers.reduce((sum, one) => sum + one.layout.pages, 0)
        ? layout.pages % 2
        : 0
    return Array.from({ length: layout.pages + backs }, (_, at) => ({
      paper: number,
      page: at + 1,
      layout,
    }))
  })
  return sides.map(({ paper, page, layout }, at) => ({
    paper,
    page,
    boxes: layout.boxes.filter(box => box.page === page),
    canvas: canvases[at],
  }))
}

/** Writes a name and answers on a page. `right` holds the right answers as Egret gives them;
 * `instead` holds what is written in place of some: a number as text, or the list of the boxes
 * ticked. */
export function answer(side, right, { name = '', instead = {}, ...pen } = {}) {
  fillIn(
    side.canvas,
    side.boxes,
    box => {
      if (box.kind === 'name') return name
      const said =
        instead[box.key] ??
        asked(
          box,
          right.find(one => one.key === box.key),
        )
      return typeof said === 'string' ? (said[box.option] ?? '') : said.includes(box.option)
    },
    pen,
  )
}

const asked = (box, { expected, expectedBox }) =>
  box.kind === 'numeric' ? String(expected) : [expectedBox]

/** A zip file that says nothing of when it was made. */
export const zipOf = files => Buffer.from(zipSync(files, { mtime: new Date('2026-01-15') }))
