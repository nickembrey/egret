/** A unit: the classes in it. */
import type { Course } from '../../src/course/schema'
import { memory } from '../memory'
import { buttonThatAsks, nameForm } from '../shared/controls'
import { type Child, h } from '../shared/element'
import { counted } from '../shared/wording'
import { upDownButtons } from './controls'
import { courseNow, placeOfClass, unitHeading } from './course-now'
import type { CourseScreen } from './course-screen'
import { moveStep, unitIn } from './outline-changes'

type Unit = Course['units'][number]

export function unitView(screen: CourseScreen, id: string): Child {
  const { course } = courseNow()
  const unit = course.units.find(one => one.id === id)
  if (!unit) {
    return [
      h('h1', {}, 'This unit is no longer in the course'),
      h('p', {}, h('a', { href: '#q' }, 'All quizzes')),
    ]
  }
  return [
    h(
      'div',
      { class: 'row ends' },
      h('span', { class: 'quiet' }, course.title),
      screen.opener('unit', 'Edit this unit'),
    ),
    h('h1', {}, unitHeading(unit, ': ')),
    memory.openPart === 'unit' && unitForm(screen, unit),
    h(
      'section',
      { class: 'card' },
      unit.classes.length
        ? unit.classes.map(classLine)
        : h('p', { class: 'quiet' }, 'No class yet. Add one from the outline.'),
    ),
  ]
}

function classLine({ id, title, about, items }: Unit['classes'][number]): HTMLElement {
  const holds = items.length ? counted(items.length, 'thing', 'things') : 'nothing in it yet'
  return h(
    'div',
    { class: 'thing' },
    h('span', { class: 'kind' }, placeOfClass(id)!.number),
    h(
      'div',
      { class: 'what' },
      h('a', { href: `#c/${id}` }, title),
      h('small', {}, about ? `${about} · ${holds}` : holds),
    ),
  )
}

function unitForm(screen: CourseScreen, { id, title }: Unit): HTMLElement {
  const name = nameForm(
    'Name of the unit',
    'Save',
    typed =>
      screen.change(course => {
        unitIn(course, id).title = typed
        memory.openPart = null
      }),
    { value: title },
  )
  // What is typed and not saved yet is saved with the move, which draws this card again.
  const move = (by: 1 | -1) =>
    screen.change(course => {
      unitIn(course, id).title = name.querySelector('input')!.value.trim() || title
      moveStep(course.units, id, by)
    })
  return h(
    'section',
    { class: 'card open' },
    name,
    h('div', { class: 'under row' }, upDownButtons(screen, move), removeButton(screen, id)),
  )
}

function removeButton(screen: CourseScreen, id: string): HTMLElement {
  const { classes } = unitIn(courseNow().course, id)
  const which = classes.length === 1 ? 'its class' : `its ${classes.length} classes`
  const question = classes.some(({ items }) => items.length)
    ? `Remove the unit and ${which}, and move what is in them to the “Removed” folder? Quizzes stay in the list.`
    : 'Remove this unit and its classes?'
  return buttonThatAsks('Remove this unit', { question, yes: 'Remove the unit' }, async () => {
    await screen.change(course => {
      course.units = course.units.filter(unit => unit.id !== id)
      memory.openPart = null
    })
    location.hash = '#q'
  })
}
