/** Makes the PDF of papers, and says where their boxes are. */
import { messageOf } from '../shared/errors'
import type { PaperContent } from './content'
import { type Doc, newDocument } from './drawing'
import { NAME_BOX, PAGE, type PaperLayout, TOP } from './measurements'
import {
  countPdfPages,
  layOutPages,
  type Measured,
  type PageStart,
  spaceAbove,
} from './page-breaks'
import { drawPageFrame } from './page-frame'
import { type Step, stepsOf } from './steps'

/** Lays out every paper, each starting on a new sheet, and returns the PDF with the place of every
 * answer box and what each paper's pages begin with. With `duplex`, a paper with an odd number of
 * pages gets a blank last page so the next paper starts on a fresh sheet. */
export async function renderPapers(
  papers: PaperContent[],
  options: { duplex?: boolean } = {},
): Promise<{ pdf: Buffer; layouts: PaperLayout[]; turns: PageStart[][] }> {
  const doc = newDocument(PAGE.height)
  const pdf = everythingWrittenBy(doc)
  // What is drawn here is only measured.
  const scratch = newDocument(30_000)
  scratch.addPage()
  const layouts: PaperLayout[] = []
  const turns: PageStart[][] = []
  for (const paper of papers) {
    const pages = pagesOf(paper, scratch)
    const layout = drawPaper(doc, paper, pages)
    if (countPdfPages(layout, options.duplex === true) > layout.pages) doc.addPage()
    layouts.push(layout)
    turns.push(pages.slice(1).map(([first]) => ({ block: first!.block, within: first!.within })))
  }
  doc.end()
  return { pdf: await pdf, layouts, turns }
}

function everythingWrittenBy(doc: Doc): Promise<Buffer> {
  const chunks: Buffer[] = []
  return new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk as Buffer))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
}

/** A step with its height, and where it comes from: a block by its place among the paper's, and
 * whether the step begins partway through it. */
type PlacedStep = Step & Measured & PageStart

function pagesOf(paper: PaperContent, scratch: Doc): PlacedStep[][] {
  const steps = paper.blocks.flatMap((content, block) =>
    stepsOf(content).map((step, nth) => ({ ...step, block, within: nth > 0 })),
  )
  const measured = steps.map(step => ({ ...step, height: step.draw(scratch, 0) }))
  try {
    return layOutPages(measured)
  } catch (error) {
    throw new Error(`${paper.title}: ${messageOf(error)}`, { cause: error })
  }
}

function drawPaper(doc: Doc, paper: PaperContent, pages: PlacedStep[][]): PaperLayout {
  const firstPage = doc.bufferedPageRange().count
  const layout: PaperLayout = {
    pages: pages.length,
    boxes: [{ page: 1, key: 'name', kind: 'name', rect: NAME_BOX }],
  }
  for (const [index, steps] of pages.entries()) {
    doc.addPage()
    let y = TOP
    for (const step of steps) {
      y += spaceAbove(y, step)
      y = step.draw(doc, y, box => layout.boxes.push({ ...box, page: index + 1 }))
    }
  }
  for (const index of pages.keys()) {
    doc.switchToPage(firstPage + index)
    drawPageFrame(doc, paper, index + 1, pages.length)
  }
  return layout
}
