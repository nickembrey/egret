/** Changes a class: its name, what it is for, its place, or that it is there. */
import type { Course, CourseClass } from '../../src/course/schema'
import { memory } from '../memory'
import { buttonThatAsks } from '../shared/controls'
import { h } from '../shared/element'
import { attempt } from '../shared/work'
import { numbered, picker, upDownButtons } from './controls'
import { courseNow } from './course-now'
import type { CourseScreen } from './course-screen'
import { classIn, moveClassToUnit, moveStep, unitIn } from './outline-changes'

export function classForm(
  screen: CourseScreen,
  unit: Course['units'][number],
  one: CourseClass,
): HTMLElement {
  const text = (value: string, maxlength: number, takesCursor = false) =>
    h('input', { type: 'text', value, maxlength, 'data-first': takesCursor })
  const title = text(one.title, 200, true)
  const about = text(one.about, 1000)
  const said = h('span')
  const keepTyped = (course: Course) =>
    Object.assign(classIn(course, one.id), {
      title: title.value.trim() || one.title,
      about: about.value.trim(),
    })
  const save = attempt(said, async () => {
    if (!title.value.trim()) throw new Error('A class needs a name.')
    await screen.change(course => {
      keepTyped(course)
      memory.openPart = null
    })
  })
  return h(
    'section',
    { class: 'card open' },
    h(
      'form',
      { class: 'fields', onsubmit: save },
      h('label', {}, 'Name of the class', title),
      h('label', {}, 'What students can do after it (one line, if you like)', about),
      h('p', { class: 'row' }, h('button', { class: 'primary' }, 'Save'), said),
    ),
    h(
      'div',
      { class: 'row' },
      placeOf(screen, unit, one, keepTyped),
      removeButton(screen, unit.id, one),
    ),
  )
}

/** Moves the class. What is typed on the card and not saved yet is saved with that, since the card
 * is then drawn again. */
const placeOf = (
  screen: CourseScreen,
  unit: Course['units'][number],
  { id }: CourseClass,
  keepTyped: (course: Course) => void,
) => [
  picker(screen, 'Unit', { options: numbered(courseNow().course.units), now: unit.id }, to =>
    screen.change(course => {
      keepTyped(course)
      moveClassToUnit(course, id, to)
    }),
  ),
  upDownButtons(screen, by =>
    screen.change(course => {
      keepTyped(course)
      moveStep(unitIn(course, unit.id).classes, id, by)
    }),
  ),
]

function removeButton(screen: CourseScreen, unit: string, { id, items }: CourseClass) {
  const question = items.length
    ? 'Remove the class and move what is in it to the “Removed” folder? Its quizzes stay in the list.'
    : 'Remove this class?'
  return buttonThatAsks('Remove this class', { question, yes: 'Remove the class' }, async () => {
    await screen.change(course => {
      for (const one of course.units) one.classes = one.classes.filter(other => other.id !== id)
      memory.openPart = null
    })
    location.hash = `#u/${unit}`
  })
}
