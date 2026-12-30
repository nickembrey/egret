/** The copies and two-sided controls with the button that makes papers of a quiz. */
import { h } from '../shared/element'
import { addressOfFile, send } from '../shared/server'
import { attempt } from '../shared/work'
import { counted } from '../shared/wording'

/** Beside the button it says the printing that was made, with its papers to print, or why none was;
 * `before` runs first, and `after` once one is made. */
export function makePapersRow(
  quiz: string,
  { before, after }: { before?: () => Promise<void>; after: () => Promise<void> },
): HTMLElement {
  const copies = h('input', { type: 'number', min: 1, max: 500, value: 30 })
  const duplex = h('input', { type: 'checkbox' })
  const said = h('span')
  const make = attempt(said, async () => {
    await before?.()
    const { code, papers } = await send<{ code: string; papers: number }>('/api/print', {
      quiz,
      copies: Number(copies.value),
      duplex: duplex.checked,
    })
    await after()
    const file = addressOfFile(`/files/printings/${code}/papers.pdf`)
    const made = `${counted(papers, 'paper is', 'papers are')} made, with the code ${code}. `
    return [
      h('span', { class: 'good' }, made),
      h('a', { href: file, target: '_blank' }, 'Open them to print (PDF)'),
      h('span', {}, ' Once they are written on and scanned, go to '),
      h('a', { href: '#s' }, 'Scans and grades'),
      '.',
    ]
  })
  return h(
    'div',
    { class: 'row' },
    h('label', {}, copies, ' papers'),
    h('label', {}, duplex, ' two-sided'),
    h('button', { class: 'primary', onclick: make }, 'Make papers'),
    said,
  )
}
