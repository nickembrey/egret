/** The list of students that a name which was read is compared with: a box with one on each line.
 * As in a quiz's editor, what is typed and not saved yet is saved as the screen is left. */
import type { RosterForScreen } from '../../src/names/roster'
import type { Screen } from '../memory'
import { readAgainButton } from '../navigation'
import { LEFT_ALONE } from '../shared/controls'
import { type Child, h } from '../shared/element'
import { ask, isOutdated, send } from '../shared/server'
import { attempt } from '../shared/work'
import { counted } from '../shared/wording'

export async function studentsScreen(): Promise<Screen> {
  const list = new ListOfStudents(await ask<RosterForScreen>('/api/students'))
  const said = h('span', { role: 'status' })
  const save = attempt(said, () => list.save())
  return {
    unsaved: () => list.isChanged(),
    async leave() {
      if (!list.isChanged() || list.isOutdated) return
      await save()
      if (list.isChanged()) throw new Error('not saved')
    },
    nodes: [
      h('p', {}, h('a', { href: '#' }, '← Course')),
      h('h1', {}, 'Students'),
      h(
        'p',
        {},
        'When Egret reads the name on a paper, it suggests the student on this list whose name is closest. You see the name as written beside it, and decide.',
      ),
      h(
        'section',
        { class: 'panel' },
        list.count,
        h(
          'p',
          { class: 'quiet' },
          'Type or paste one student on each line, written as you want the name in your grades. “Wren Abbott” and “Abbott, Wren” both work.',
        ),
        list.box,
        h(
          'p',
          { class: 'row' },
          h('button', { class: 'primary', onclick: save }, 'Save the list'),
          said,
        ),
      ),
    ],
  }
}

class ListOfStudents {
  readonly count = h('h2')
  readonly box = h('textarea', {
    class: 'list',
    'aria-label': 'Students, one on each line',
    ...LEFT_ALONE,
  })
  /** Whether the list was changed elsewhere since it was read. What is typed can then still be
   * copied from the box, and the screen is left or read again without saving it. */
  isOutdated = false
  #saved: RosterForScreen

  constructor(saved: RosterForScreen) {
    this.#saved = saved
    this.#show()
  }

  #show(): void {
    const { students } = this.#saved
    const count = students.length
    this.count.textContent = count ? counted(count, 'student', 'students') : 'Nobody yet'
    this.box.value = this.box.defaultValue = students.map(name => `${name}\n`).join('')
  }

  isChanged(): boolean {
    return this.box.value !== this.box.defaultValue
  }

  async save(): Promise<Child> {
    const { fingerprint } = this.#saved
    const students = this.box.value.split('\n')
    try {
      this.#saved = await send<RosterForScreen>('/api/students', { fingerprint, students })
    } catch (error) {
      if (!isOutdated(error)) throw error
      this.isOutdated = true
      return h(
        'span',
        { class: 'error' },
        'The list was changed elsewhere since it was opened here, so this was not saved. ',
        readAgainButton('Show it as it is now'),
      )
    }
    this.#show()
    return h('span', { class: 'good' }, 'Saved')
  }
}
