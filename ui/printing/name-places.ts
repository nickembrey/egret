/** Where each paper's name is set. A paper has no name until the instructor sets one: what was read
 * is shown as read, and a student from the list is put in the box only when Egret suggests one, to
 * accept or change. */
import { LEFT_ALONE } from '../shared/controls'
import { type Child, h } from '../shared/element'
import type { PaperLines } from './paper-lines'
import { pictureOf } from './pictures'
import type { PaperShown, PrintingShown } from './printing-shown'
import type { PrintingWork } from './printing-work'

export const needsName = (paper: PaperShown): boolean => paper.scanned && !paper.name

/** A paper's name box, and the line under it that says what was read. */
interface Place {
  input: HTMLInputElement
  under: HTMLElement
  /** Whether the name was read already when the box was last filled. */
  isRead: boolean
}

export class NamePlaces {
  readonly #places = new Map<number, Place>()
  readonly #unread = h('span')
  readonly #readButton: HTMLButtonElement
  readonly #readSaid = h('span')

  constructor(
    readonly work: PrintingWork,
    readonly lines: PaperLines,
  ) {
    const read = work.attempt(this.#readSaid, () => this.#readNames())
    this.#readButton = h('button', { onclick: read }, 'Read the names')
  }

  /** The names still to be set, together. */
  panel(papers: PaperShown[]): HTMLElement {
    this.#tellUnread(this.work.opened)
    return h(
      'section',
      { class: 'panel' },
      h('h2', {}, 'Names to add'),
      IN_EXAMPLE ? notInExample() : this.#reading(),
      h(
        'div',
        {},
        papers.map(paper => this.place(paper)),
      ),
    )
  }

  /** The place a paper's name is set, the only one on the screen: among the names to set, or in the
   * paper itself when it had a name already or has no page scanned. */
  place(paper: PaperShown): HTMLElement {
    const { opened, code } = this.work
    const { number, label, name, scanned, nameScan } = paper
    const said = h('span')
    const under = h('div', { class: 'quiet' }, scanned && readOfName(opened, paper))
    // The box offers no names as the instructor types: a name is suggested only as Egret read it.
    const input = h('input', {
      type: 'text',
      value: name || suggestedName(opened, paper),
      placeholder: 'Student name',
      'aria-label': `The name on paper ${label}`,
      'data-paper': number,
      ...LEFT_ALONE,
    })
    this.#places.set(number, { input, under, isRead: paper.nameRead !== null })
    // A name is set by its button alone: the Enter key also serves a keyboard that composes
    // characters, and is left to it.
    const save = this.work.attempt(said, () => this.#saveName(paper))
    const shows = 'the name as written'
    const picture = { code, paper: number, file: opened.namePicture, scan: nameScan, shows }
    return h(
      'div',
      { class: 'name' },
      // Among the names to add, each row says which paper it is of; in a paper of its own, that
      // stands on the paper's line.
      needsName(paper) && h('span', { class: 'quiet of' }, `Paper ${label}`),
      scanned && h('div', { class: 'seen' }, pictureOf(picture)),
      h(
        'div',
        { class: 'row' },
        input,
        h('button', { class: name ? null : 'primary', onclick: save }, 'Save name'),
        said,
      ),
      under,
    )
  }

  async #saveName(paper: PaperShown): Promise<Child> {
    const { input, under } = this.#places.get(paper.number)!
    const name = input.value.trim()
    if (!name) throw new Error('Type the name first.')
    const view = await this.work.save(paper, { name })
    this.lines.sayName(paper, name)
    // The box then holds the name as it was saved, the spaces around it gone.
    input.value = input.defaultValue = name
    // With a name set, what is said of the names is said again: this paper is no longer one whose
    // name waits to be read.
    const now = view.papers.find(one => one.number === paper.number)!
    if (now.scanned) under.textContent = readOfName(view, now)
    this.#tellUnread(view)
    this.work.show(view)
    return h('span', { class: 'good' }, 'Saved')
  }

  #reading(): HTMLElement {
    const hasStudents = this.work.opened.roster.length > 0
    return h(
      'div',
      {},
      h('p', { class: 'row' }, this.#unread, this.#readButton, this.#readSaid),
      !hasStudents &&
        h(
          'p',
          { class: 'quiet' },
          'Egret can suggest a student for each name it reads. ',
          h('a', { href: '#students' }, 'Give it your list of students'),
          '.',
        ),
    )
  }

  /** Counts the name boxes that can be read and have not been; with none, there is nothing for the
   * button to do. */
  #tellUnread({ names: { waiting } }: PrintingShown): void {
    const names = waiting === 1 ? 'one name' : `${waiting} names`
    this.#unread.textContent = waiting ? `Egret can try to read ${names} for you to confirm.` : ''
    this.#readButton.hidden = !waiting
  }

  /** What is read is shown under each paper that has no name yet. */
  async #readNames(): Promise<Child> {
    const { lines, view } = await this.work.readNames()
    for (const paper of view.papers) this.#showRead(view, paper)
    this.#tellUnread(view)
    return lines.map(line =>
      h('div', { class: /NOT READ|has not been scanned/.test(line) ? 'error' : '' }, line),
    )
  }

  /** A suggestion is put in the box of a paper whose name box was read just now, and only if
   * nothing is typed there: a box whose reading the screen already showed is left as the instructor
   * has it, emptied or not. */
  #showRead(view: PrintingShown, paper: PaperShown): void {
    const place = this.#places.get(paper.number)
    if (!place) return
    const { input, under, isRead } = place
    if (paper.scanned) under.textContent = readOfName(view, paper)
    place.isRead = paper.nameRead !== null
    const suggested = suggestedName(view, paper)
    const isReadNow = place.isRead && !isRead
    if (isReadNow && suggested && !paper.name && input.value === '') {
      input.value = input.defaultValue = suggested
    }
  }
}

const notInExample = (): HTMLElement =>
  h(
    'p',
    { class: 'quiet' },
    'Egret can also read names and suggest students from your list. This example does not, so type them here.',
  )

/** The student to put in a paper's name box, if Egret suggests one. */
const suggestedName = ({ names }: PrintingShown, { number }: PaperShown): string =>
  names.names[number]?.match ?? ''

/** What was read of a paper's name. That stays shown also once the paper has a name; a suggestion
 * is for a paper that has none. */
function readOfName({ names, roster }: PrintingShown, paper: PaperShown): string {
  const { nameRead: read, name, number } = paper
  if (read === null) return name || IN_EXAMPLE ? '' : 'Egret has not read this name.'
  if (read === '') return 'Egret found nothing it could read here.'
  const said = `Read as “${read}”.`
  const guess = names.names[number]
  if (name || !guess) return said
  if (guess.match) return `${said} Closest on your list of students: ${guess.match}.`
  return roster.length ? `${said} No one student on your list fits this.` : said
}
