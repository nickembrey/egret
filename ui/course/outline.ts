/** The outline of the course, which stands beside each of its screens. */
import type { Course } from '../../src/course/schema'
import { memory } from '../memory'
import { nameForm } from '../shared/controls'
import { draggable, takesDragged } from '../shared/dragging'
import { type Child, h, nodesIn } from '../shared/element'
import { courseNow, placeOfClass, unitHeading } from './course-now'
import type { CourseScreen } from './course-screen'
import { moveClassBefore, moveClassToUnit, moveItem, newId } from './outline-changes'
import { searchResults } from './search'

type Unit = Course['units'][number]

export function outline(screen: CourseScreen): Child {
  const { course } = courseNow()
  const everything = h(
    'div',
    {},
    course.units.map(unit => unitInOutline(screen, unit)),
    h(
      'p',
      { class: 'row' },
      screen.opener('add-class', 'Add a class'),
      screen.opener('add-unit', 'Add a unit'),
    ),
    memory.openPart === 'add-class' && classForm(screen),
    memory.openPart === 'add-unit' && unitForm(screen),
    otherScreens(screen),
  )
  const inner = h('div', { class: 'inner' }, courseTitle(screen), searchBox(everything), everything)
  return [menuButton(screen, course.title), inner]
}

/** On a narrow window the outline is folded away while a class is on show. */
function menuButton({ side }: CourseScreen, title: string): HTMLElement {
  const menu = h(
    'button',
    {
      class: 'menu',
      'aria-expanded': 'false',
      onclick: () => {
        const isShown = side.classList.toggle('shown')
        menu.setAttribute('aria-expanded', String(isShown))
      },
    },
    `${title}: outline`,
  )
  return menu
}

function courseTitle(screen: CourseScreen): HTMLElement {
  const { title } = courseNow().course
  const rename = (name: string) =>
    screen.change(course => {
      course.title = name
      memory.openPart = null
    })
  return h(
    'div',
    { class: 'row ends' },
    memory.openPart === 'course'
      ? nameForm('The course', 'Save', rename, { value: title })
      : [h('h2', {}, title), screen.opener('course', 'Rename')],
  )
}

/** A box to find anything in the course with. What is found stands in place of the outline. */
function searchBox(everything: HTMLElement): Child {
  const label = 'Find anything in the course'
  const found = h('div')
  const search = () => {
    const text = box.value.trim()
    everything.hidden = text !== ''
    found.replaceChildren(...nodesIn(text ? searchResults(text) : null))
  }
  const box = h('input', {
    type: 'text',
    placeholder: label,
    'aria-label': label,
    spellcheck: 'false',
    oninput: search,
  })
  return [box, found]
}

function unitInOutline(screen: CourseScreen, unit: Unit): Child {
  const isFolded = memory.foldedUnits.has(unit.id)
  const isOnShow = screen.part === 'unit' && screen.id === unit.id
  const fold = () => {
    if (isFolded) memory.foldedUnits.delete(unit.id)
    else memory.foldedUnits.add(unit.id)
    screen.draw()
  }
  const line = h(
    'div',
    { class: `unit${isOnShow ? ' on' : ''}` },
    h(
      'button',
      {
        class: 'fold',
        'aria-expanded': String(!isFolded),
        'aria-label': `${unit.title}: show its classes`,
        onclick: fold,
      },
      isFolded ? '›' : '⌄',
    ),
    h('a', { href: `#u/${unit.id}` }, unitHeading(unit)),
  )
  return [
    takesDragged(line, ['class'], ({ id }) =>
      screen.tellChange(course => moveClassToUnit(course, id, unit.id)),
    ),
    h(
      'div',
      { hidden: isFolded },
      unit.classes.map(({ id }) => classInOutline(screen, id)),
    ),
  ]
}

function classInOutline(screen: CourseScreen, id: string): HTMLElement {
  const { one, number } = placeOfClass(id)!
  const isOnShow = screen.part === 'class' && screen.id === id
  const link = h(
    'a',
    {
      class: `class${isOnShow ? ' on' : ''}`,
      href: `#c/${id}`,
      'aria-current': isOnShow ? 'page' : null,
    },
    h('i', {}, number),
    h('span', {}, one.title),
  )
  return takesDragged(draggable(link, { kind: 'class', id }), ['class', 'item'], thing =>
    screen.tellChange(course => {
      if (thing.kind === 'class') moveClassBefore(course, thing.id, id)
      else moveItem(course, thing.id, { to: id })
    }),
  )
}

/** Adds a class to the unit on show, or that of the class on show, or else to the last. */
const classForm = (screen: CourseScreen): HTMLElement =>
  nameForm('What is the class about?', 'Add', async title => {
    const added = { id: newId(), title, about: '', items: [] }
    await screen.change(course => {
      if (!course.units.length) course.units.push({ id: newId(), title: 'First unit', classes: [] })
      const isHere = ({ id, classes }: Unit) =>
        (screen.part === 'unit' && id === screen.id) ||
        (screen.part === 'class' && classes.some(one => one.id === screen.id))
      const unit = course.units.find(isHere) ?? course.units.at(-1)!
      unit.classes.push(added)
      memory.foldedUnits.delete(unit.id)
      memory.openPart = null
    })
    location.hash = `#c/${added.id}`
  })

const unitForm = (screen: CourseScreen): HTMLElement =>
  nameForm('What is the unit called?', 'Add', title =>
    screen.change(course => {
      course.units.push({ id: newId(), title, classes: [] })
      memory.openPart = null
    }),
  )

function otherScreens({ part }: CourseScreen): HTMLElement {
  const { quizzes, students } = courseNow()
  return h(
    'p',
    {},
    h(
      'a',
      { class: `class all${part === 'quizzes' ? ' on' : ''}`, href: '#q' },
      `All quizzes (${quizzes.length})`,
    ),
    h('a', { class: 'class all', href: '#students' }, `Students (${students})`),
  )
}
