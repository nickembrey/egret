/** A screen of the course: the outline at the left, and a class, a unit or the list of quizzes. */
import { classesOf } from '../../src/course/parts'
import type { Course } from '../../src/course/schema'
import type { CourseForScreen } from '../../src/web/answers/course'
import { type Dropped, memory, type Screen } from '../memory'
import { type Attributes, type Child, h, nodesIn } from '../shared/element'
import { filesDropped } from '../shared/files'
import { isOutdated, send } from '../shared/server'
import { type Action, attempt, sayError } from '../shared/work'
import type { TakeFiles } from './add-files'
import { classView } from './class-view'
import { courseNow, readCourse } from './course-now'
import { library } from './library'
import { outline } from './outline'
import { unitView } from './unit-view'
import { welcome } from './welcome'

/** What stands beside the outline. */
type Part = 'start' | 'class' | 'unit' | 'quizzes'

const CHANGED_ELSEWHERE =
  'The course was changed elsewhere. It is shown as it is now, and your last change was not saved. Make it again.'

/** Coming from one screen of the course to another shows at once what was last read, and then what
 * the folder holds if that is something else. */
export async function courseScreen(part: Part, id = ''): Promise<Screen> {
  if (!memory.course) await readCourse()
  const first = part === 'start' ? classesOf(courseNow().course)[0] : undefined
  const screen = first ? new CourseScreen('class', first.id) : new CourseScreen(part, id)
  screen.draw()
  const drawn = JSON.stringify(memory.course)
  return {
    layout: 'wide',
    nodes: [screen.side, screen.body],
    shown: () => screen.bringUpToDate(drawn),
    drop: (dropped, on) => screen.takeFiles(dropped, on),
  }
}

export class CourseScreen {
  readonly side = h('aside')
  readonly body = h('section', { class: 'body' })
  /** Says what came of a change that was made otherwise than by a button beside which it can be
   * said. */
  readonly #told = h('div', { role: 'status' })
  /** What the cards on the screen do with files dropped on them. */
  readonly #takers = new WeakMap<Element, TakeFiles>()

  constructor(
    readonly part: Part,
    readonly id: string,
  ) {}

  draw(): void {
    this.side.replaceChildren(...nodesIn(outline(this)))
    this.body.replaceChildren(this.#told, ...nodesIn(this.#view()))
  }

  #view(): Child {
    if (this.part === 'class') return classView(this, this.id)
    if (this.part === 'unit') return unitView(this, this.id)
    const { course, quizzes } = courseNow()
    const isEmpty = !course.units.length && !quizzes.length
    return this.part === 'start' && isEmpty ? welcome(this) : library(this)
  }

  /** Changes the outline, saves it and draws it as it then is. */
  async change(alter: (course: Course) => unknown): Promise<void> {
    const { fingerprint } = courseNow()
    const course = structuredClone(courseNow().course)
    alter(course)
    try {
      memory.course = await send<CourseForScreen>('/api/course', { fingerprint, course })
    } catch (error) {
      if (!isOutdated(error)) throw error
      await readCourse()
      this.draw()
      // Said at the top: drawing the screen again takes away the place beside the button.
      const why = new Error(CHANGED_ELSEWHERE)
      sayError(this.#told, why)
      scrollTo(0, 0)
      throw why
    }
    this.#told.replaceChildren()
    this.draw()
  }

  /** Makes a change that is told of at the top of the screen. */
  tell(action: Action): Promise<void> {
    return attempt(this.#told, action)()
  }

  /** Changes the outline, and tells of it at the top of the screen. */
  tellChange(alter: (course: Course) => unknown): Promise<void> {
    return this.tell(() => this.change(alter))
  }

  /** Reads the course anew after something else than its outline was changed, and closes the part
   * that was open for it. */
  async drawAnew(): Promise<void> {
    await readCourse()
    memory.openPart = null
    this.draw()
  }

  /** Opens a part of the screen that changes something, or closes it when it is open. */
  toggle(part: string): void {
    memory.openPart = memory.openPart === part ? null : part
    this.draw()
    if (!memory.openPart) return
    const firstIn = (side: HTMLElement) => side.querySelector<HTMLElement>('[data-first]')
    const first = firstIn(this.side) ?? firstIn(this.body)
    first?.focus()
  }

  /** A button that opens a part. */
  opener(part: string, label: string, more: Attributes = {}): HTMLElement {
    return h(
      'button',
      {
        class: 'plain',
        'aria-expanded': String(memory.openPart === part),
        ...more,
        onclick: () => this.toggle(part),
      },
      label,
    )
  }

  /** Lets files be dropped on a card. */
  takesFiles<Card extends HTMLElement>(card: Card, take: TakeFiles): Card {
    this.#takers.set(card, take)
    return card
  }

  takeFiles(dropped: Dropped[], on: EventTarget | null): void {
    const card = on instanceof Element ? on.closest('[data-drop]') : null
    const take = card ? this.#takers.get(card) : undefined
    if (take) {
      void take(() => filesDropped(dropped))
    } else {
      void this.tell(() => {
        throw new Error('Drop files on the section they belong in.')
      })
    }
  }

  async bringUpToDate(drawn: string): Promise<void> {
    try {
      await readCourse()
      if (JSON.stringify(memory.course) !== drawn) this.draw()
    } catch (error) {
      sayError(this.#told, error)
    }
  }
}
