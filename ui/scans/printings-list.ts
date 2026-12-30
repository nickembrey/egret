/** The printings, newest first, each with what is left to do in it, its papers to print and its
 * grades. */
import type { PrintingProgress } from '../../src/web/printing-for-screen'
import { h } from '../shared/element'
import { addressOfFile } from '../shared/server'
import { counted } from '../shared/wording'

export function printingsList(printings: PrintingProgress[]): HTMLElement {
  if (!printings.length) return h('p', { class: 'quiet' }, 'Papers you make are listed here.')
  return h('div', {}, printings.map(printingLine))
}

function printingLine(printing: PrintingProgress): HTMLElement {
  const { code, title, open, error } = printing
  if (error) return h('div', { class: 'line error' }, `The papers ${code} cannot be read: ${error}`)
  const screen = `#p/${code}`
  const made = new Date(printing.createdAt).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  return h(
    'div',
    { class: 'line' },
    h(
      'div',
      {},
      h('a', { class: 'title', href: screen }, title),
      h('div', { class: 'quiet' }, `${code} · made ${made}`),
      h('div', { class: 'quiet' }, howFarScanned(printing)),
    ),
    h(
      'div',
      { class: 'row' },
      h('a', papersLink(code), 'Papers (PDF)'),
      h('a', gradesLink(code), 'Grades (CSV)'),
      h(
        'a',
        { class: `button${open ? ' primary' : ''}`, href: screen },
        open ? `Check ${counted(open, 'answer', 'answers')}` : 'See the papers',
      ),
    ),
  )
}

/** A paper with a page still to scan is said: its answers on that page have no grade yet. */
function howFarScanned({ scanned, papers, partly }: PrintingProgress): string {
  const inPart = partly ? `, ${partly} of them with a page not scanned` : ''
  return `${scanned} of ${counted(papers, 'paper', 'papers')} scanned${inPart}`
}

/** The papers of a printing, to open and print. */
export const papersLink = (code: string) => ({
  href: addressOfFile(`/files/printings/${code}/papers.pdf`),
  target: '_blank',
})

/** The grades of a printing, to save. */
export const gradesLink = (code: string) => ({
  href: addressOfFile(`/api/printings/${code}/grades.csv`),
  download: `${code}-grades.csv`,
})
