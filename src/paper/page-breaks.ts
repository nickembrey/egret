/** Where the pages of a paper begin, and how many there are. */
import type { PaperLayout } from './measurements'

/** What the second page of a paper, and each after it, begins with: a block by its place among the
 * paper's, and whether the page takes it up partway through. */
export interface PageStart {
  block: number
  within: boolean
}

/** The pages a paper takes in the PDF: its own, and a blank back when it is printed two-sided and
 * has an odd number. */
export const countPdfPages = (layout: PaperLayout, duplex: boolean) =>
  layout.pages + (duplex && layout.pages % 2 ? 1 : 0)
