/** Makes the PDF of papers, and says where their boxes are. */
import type { Block } from '../quiz/blocks'
import { newDocument, drawPageFrame } from './drawing'
import { BOTTOM, NAME_BOX, PAGE, type PaperLayout, TOP } from './measurements'
import { countPdfPages, type PageStart } from './page-breaks'
import { steps } from './steps'

export interface PaperContent {
  /** Printed on every page, e.g. K7Q2-017. */
  label: string
  /** The QR text of a page is this plus the page number. */
  code: string
  title: string
  blocks: Array<
    Exclude<Block, { kind: 'question' }> | (Extract<Block, { kind: 'question' }> & { key: string })
  >
}

/** Lays out every paper, each starting on a new sheet, and returns the PDF with the place of every
 * answer box and what each paper's pages begin with. With `duplex`, a paper with an odd number of
 * pages gets a blank last page so the next paper starts on a fresh sheet. */
export async function renderPapers(
  papers: PaperContent[],
  options: { duplex?: boolean } = {},
): Promise<{ pdf: Buffer; layouts: PaperLayout[]; turns: PageStart[][] }> {
  const doc = newDocument(PAGE.height)
  const scratch = newDocument(30_000)
  scratch.addPage()
  const chunks: Buffer[] = []
  doc.on('data', chunk => chunks.push(chunk as Buffer))
  const finished = new Promise<void>((resolve, reject) => {
    doc.on('end', resolve)
    doc.on('error', reject)
  })
  const layouts: PaperLayout[] = []
  const turns: PageStart[][] = []
  let firstPage = 0
  for (const paper of papers) {
    const layout: PaperLayout = {
      pages: 1,
      boxes: [{ page: 1, key: 'name', kind: 'name', rect: NAME_BOX }],
    }
    const all = paper.blocks.flatMap((block, place) =>
      steps(block).map((step, nth) => ({ ...step, block: place, within: nth > 0 })),
    )
    const turned: PageStart[] = []
    const heights = all.map(step => step.draw(scratch, 0) - 0)
    doc.addPage()
    let y = TOP
    all.forEach((step, index) => {
      // What a step needs below it on its page: itself, and what it keeps with it (a heading the
      // start of what follows, the first lines of a listing the rest of its start). A section that
      // fits on one page is never split.
      const keeps = (at: number) => {
        let chain = heights[at]!
        for (let next = at; all[next]?.keepWithNext && next + 1 < all.length; next++) {
          chain += all[next + 1]!.before + heights[next + 1]!
        }
        if (!all[at]!.opensSection) return chain
        let whole = heights[at]!
        for (let next = at + 1; next < all.length && !all[next]!.opensSection; next++) {
          whole += all[next]!.before + heights[next]!
        }
        return whole <= BOTTOM - TOP ? Math.max(chain, whole) : chain
      }
      // Headings one straight after another go together with what the last of them keeps. Whether
      // they need a new page is decided once, at the first of them; one that follows a heading
      // never starts a page of its own.
      let needed = 0
      let last = index
      while (all[last]!.opensSection && all[last + 1]?.opensSection) {
        needed += heights[last]! + all[last + 1]!.before
        last++
      }
      needed += keeps(last)
      if (step.opensSection && all[index - 1]?.opensSection) needed = 0
      const before = y === TOP ? 0 : step.before
      if (y + before + needed > BOTTOM && y > TOP) {
        doc.addPage()
        layout.pages++
        y = TOP
        turned.push({ block: step.block, within: step.within })
      } else {
        y += before
      }
      if (heights[index]! > BOTTOM - TOP) {
        throw new Error(`${paper.title}: one question or table is taller than a page`)
      }
      y = step.draw(doc, y, box => layout.boxes.push({ ...box, page: layout.pages }))
    })
    for (let page = 1; page <= layout.pages; page++) {
      doc.switchToPage(firstPage + page - 1)
      drawPageFrame(doc, paper, page, layout.pages)
    }
    firstPage += layout.pages
    if (countPdfPages(layout, options.duplex === true) > layout.pages) {
      doc.addPage()
      firstPage++
    }
    layouts.push(layout)
    turns.push(turned)
  }
  doc.end()
  await finished
  return { pdf: Buffer.concat(chunks), layouts, turns }
}
