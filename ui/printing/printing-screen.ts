/** A printing's screen: its readings to check and its papers. Each answer, and each paper's name,
 * stands in one place on it. The screen is read anew each time it is opened, so it shows the
 * printing as it is then. */
import type { Screen } from '../memory'
import { readAgainButton } from '../navigation'
import { type Child, h } from '../shared/element'
import { ask } from '../shared/server'
import { gradesLink, papersLink } from '../scans/printings-list'
import { answersToCheck } from './answers-to-check'
import { NamePlaces, needsName } from './name-places'
import { PaperLines } from './paper-lines'
import type { PrintingShown } from './printing-shown'
import { PrintingWork } from './printing-work'

export async function printingScreen(code: string): Promise<Screen> {
  if (!/^[A-HJ-NP-Z2-9]{4}$/.test(code)) throw new Error("That is no printing's code.")
  const view = await ask<PrintingShown>(`/api/printings/${code}`)
  const work = new PrintingWork(code, view)
  const lines = new PaperLines(work)
  const names = new NamePlaces(work, lines)
  const toName = view.papers.filter(needsName)
  work.everything.append(
    ...answersToCheck(work),
    ...(toName.length ? [names.panel(toName)] : []),
    papersPanel(view, lines, names),
  )
  work.show(view)
  return {
    nodes: [
      h(
        'p',
        { class: 'row ends' },
        h('a', { href: '#s' }, '← All papers'),
        readAgainButton('Reload'),
      ),
      h('h1', {}, view.printing.title),
      h('div', { class: 'quiet' }, `Code ${code}`),
      lines.facts,
      downloads(code),
      work.notSaved,
      work.outdated,
      work.everything,
    ],
  }
}

const downloads = (code: string): Child =>
  h(
    'p',
    { class: 'row' },
    h('a', { class: 'button', ...gradesLink(code) }, 'Download the grades (CSV)'),
    h('a', { class: 'button', ...papersLink(code) }, 'Open the papers (PDF)'),
  )

const papersPanel = ({ papers }: PrintingShown, lines: PaperLines, names: NamePlaces) =>
  h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Papers'),
    !papers.some(paper => paper.scanned) &&
      h(
        'p',
        { class: 'quiet' },
        'None has been scanned yet. Read the scans under Scans and grades.',
      ),
    h(
      'div',
      {},
      papers.map(paper => lines.line(paper, names)),
    ),
  )
