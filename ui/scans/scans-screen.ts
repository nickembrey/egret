/** The screen of scans and grades: scans to read, and the printings. */
import type { PrintingProgress } from '../../src/web/printing-for-screen'
import { messageOf } from '../../src/shared/errors'
import type { Screen } from '../memory'
import { type Child, h } from '../shared/element'
import { chooseButton, filesDropped, type GivenFile } from '../shared/files'
import { ask } from '../shared/server'
import { attempt } from '../shared/work'
import { printingsList } from './printings-list'
import { readScans } from './read-scans'

export function scansScreen(): Screen {
  const printings = new ListOfPrintings()
  const report = h('div')
  const said = h('div')
  const read = (give: () => Promise<GivenFile[]>) =>
    attempt(said, async () => {
      report.replaceChildren()
      await readScans(await give(), report, () => printings.readAgain())
    })()
  return {
    nodes: [
      h('h1', {}, 'Scans and grades'),
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, 'Read the scanned papers'),
        h(
          'p',
          { class: 'quiet' },
          'Scan them with a document scanner, in any order. Egret finds each paper by its code, and keeps every scan in its folder.',
        ),
        placeToDrop(files => void read(async () => files)),
        said,
        report,
      ),
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, 'Check and get the grades'),
        h(
          'p',
          { class: 'quiet' },
          'Papers are made from a class, or from the list of quizzes. For an exam from several quizzes, use the exam command.',
        ),
        printings.element,
      ),
    ],
    shown: () => printings.readAgain(),
    drop: dropped => read(async () => (await filesDropped(dropped)).files),
  }
}

function placeToDrop(take: (files: GivenFile[]) => void): Child {
  const kinds = '.pdf,.png,.jpg,.jpeg,.zip'
  return h(
    'div',
    { class: 'drop' },
    h('strong', {}, 'Drop your scans here'),
    h('div', { class: 'quiet' }, 'A PDF, PNG or JPEG file, a zip file, or a whole folder'),
    h(
      'p',
      { class: 'row' },
      chooseButton('Choose files', { primary: true, multiple: true, accept: kinds }, ({ files }) =>
        take(files),
      ),
      chooseButton('Choose a folder', { webkitdirectory: true }, ({ files }) => take(files)),
    ),
  )
}

/** The printings on the screen. Only this list is read again after papers are made or scans read;
 * the rest of the screen stays as it is. */
class ListOfPrintings {
  readonly element = h('div', {}, h('p', { class: 'quiet' }, 'Reading…'))
  #timesAsked = 0

  /** Of two readings under way, the one asked for last is the one shown. */
  async readAgain(): Promise<void> {
    const mine = ++this.#timesAsked
    const list = await ask<PrintingProgress[]>('/api/printings').then(printingsList, error =>
      h('p', { class: 'error' }, messageOf(error)),
    )
    if (mine === this.#timesAsked) this.element.replaceChildren(list)
  }
}
