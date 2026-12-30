/** Where the pages of a paper begin, and how many there are. */
import { BOTTOM, type PaperLayout, TOP } from './measurements'

/** What the second page of a paper, and each after it, begins with: a block by its place among the
 * paper's, and whether the page takes it up partway through. */
export interface PageStart {
  block: number
  within: boolean
}

/** What the page breaks are decided from: the height of something drawn whole on one page, and the
 * space to leave above it. */
export interface Measured {
  before: number
  height: number
  keepWithNext?: boolean
  opensSection?: boolean
}

/** The pages a paper takes in the PDF: its own, and a blank back when it is printed two-sided and
 * has an odd number. */
export const countPdfPages = (layout: PaperLayout, duplex: boolean) =>
  layout.pages + (duplex && layout.pages % 2 ? 1 : 0)

/** Nothing leaves space above it at the top of a page. */
export const spaceAbove = (y: number, step: Measured): number => (y === TOP ? 0 : step.before)

/** Deals a paper's steps out onto pages. A step begins a new page when it does not fit on this one
 * together with what must stay with it: under a heading, the start of what follows, or its whole
 * section when a page can hold that. */
export function layOutPages<Step extends Measured>(steps: Step[]): Step[][] {
  const pages: Step[][] = [[]]
  let y = TOP
  for (const [index, step] of steps.entries()) {
    if (step.height > BOTTOM - TOP) throw new Error('one question or table is taller than a page')
    if (y > TOP && y + step.before + roomNeeded(steps, index) > BOTTOM) {
      pages.push([])
      y = TOP
    }
    y += spaceAbove(y, step) + step.height
    pages.at(-1)!.push(step)
  }
  return pages
}

/** The room a step must find below it to stand on a page. Headings one straight after another go
 * together with what the last of them keeps. Whether they need a new page is decided once, at the
 * first of them; one that follows a heading never starts a page of its own.
 *
 * So where "Part 2" and "Loops" stand straight above five questions, "Part 2" needs room for both
 * headings and all five; or, when "Loops" with its five is more than a page, for both headings and
 * the first question. */
function roomNeeded(steps: Measured[], index: number): number {
  if (steps[index]!.opensSection && steps[index - 1]?.opensSection) return 0
  let room = 0
  let last = index
  while (steps[last]!.opensSection && steps[last + 1]?.opensSection) {
    room += steps[last]!.height + steps[last + 1]!.before
    last++
  }
  return room + heightKeptTogether(steps, last)
}

/** A step and what it keeps with it: a heading the start of what follows, the first lines of a
 * listing the rest of its start. A section that fits on one page is not split, unless headings
 * above its own take up its room. */
function heightKeptTogether(steps: Measured[], index: number): number {
  let end = index
  while (steps[end]!.keepWithNext && end + 1 < steps.length) end++
  const start = heightOf(steps.slice(index, end + 1))
  if (!steps[index]!.opensSection) return start

  const next = steps.findIndex((step, place) => place > index && step.opensSection)
  const section = heightOf(steps.slice(index, next < 0 ? undefined : next))
  return section <= BOTTOM - TOP ? Math.max(start, section) : start
}

/** The height of steps one below another, without the space above the first. */
const heightOf = ([first, ...others]: Measured[]): number =>
  others.reduce((sum, step) => sum + (step.before + step.height), first!.height)
