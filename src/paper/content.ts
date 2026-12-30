/** What one paper says, before it is laid out on pages. */
import type { Block } from '../quiz/blocks'

/** A question on a paper has a key that no other question of the paper has. */
export type PaperBlock =
  Exclude<Block, { kind: 'question' }> | (Extract<Block, { kind: 'question' }> & { key: string })

/** What one paper says. */
export interface PaperContent {
  /** Printed on every page, e.g. K7Q2-017. */
  label: string
  /** The QR text of a page is this plus the page number. */
  code: string
  title: string
  blocks: PaperBlock[]
}
