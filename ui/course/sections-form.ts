/** The sections every class has: one list for the course, changed here for all of it. */
import { classesOf } from '../../src/course/parts'
import type { Course } from '../../src/course/schema'
import { nameForm } from '../shared/controls'
import { draggable, takesDragged } from '../shared/dragging'
import { h } from '../shared/element'
import { counted } from '../shared/wording'
import { upDownButtons } from './controls'
import { courseNow } from './course-now'
import type { CourseScreen } from './course-screen'
import { moveSectionBefore, moveStep, newId } from './outline-changes'

const OFTEN_USED = [
  'Lesson plan',
  'Slides',
  'Reading',
  'Handouts',
  'Homework',
  'Labs',
  'Quizzes',
  'Videos',
  'Links',
  'Solutions',
]

export function sectionsForm(screen: CourseScreen): HTMLElement {
  const { sections } = courseNow().course
  const names = new Set(sections.map(({ name }) => name.toLowerCase()))
  const others = OFTEN_USED.filter(name => !names.has(name.toLowerCase()))
  const add = (name: string) => screen.change(course => course.sections.push({ id: newId(), name }))
  const addButton = (name: string) =>
    h('button', { class: 'plain', onclick: () => void screen.tell(() => add(name)) }, name)
  return h(
    'section',
    { class: 'card open' },
    h(
      'div',
      { class: 'row ends' },
      h('h2', {}, 'Sections'),
      h('button', { class: 'primary', onclick: () => screen.toggle('sections') }, 'Done'),
    ),
    h(
      'p',
      { class: 'quiet' },
      'Every class in the course has these, in this order. Drag to reorder, or type to rename. A section with things in it cannot be removed until they are moved.',
    ),
    sections.map(section => sectionLine(screen, section)),
    h(
      'div',
      { class: 'under row' },
      nameForm('A new section', 'Add a section', add),
      others.length > 0 && h('span', { class: 'row quiet' }, 'Often used:', others.map(addButton)),
    ),
  )
}

function sectionLine(screen: CourseScreen, { id, name }: Course['sections'][number]): HTMLElement {
  const { course: now } = courseNow()
  const counts = classesOf(now)
    .map(({ items }) => items.filter(item => item.section === id).length)
    .filter(Boolean)
  const things = counts.reduce((sum, count) => sum + count, 0)
  const rename = () =>
    void screen.tellChange(course => {
      course.sections.find(one => one.id === id)!.name = box.value.trim() || name
    })
  const remove = () =>
    void screen.tellChange(course => {
      course.sections = course.sections.filter(one => one.id !== id)
    })
  const box = h('input', {
    type: 'text',
    value: name,
    maxlength: 200,
    'aria-label': `Name of the section ${name}`,
    onchange: rename,
  })
  const holds = things
    ? `${counted(things, 'thing', 'things')} in ${counted(counts.length, 'class', 'classes')}`
    : 'empty'
  const removal = {
    class: 'plain',
    disabled: things > 0 || now.sections.length === 1,
    title: things ? 'Move what is in it to another section first' : null,
    onclick: remove,
  }
  const line = h(
    'div',
    { class: 'thing' },
    h('span', { class: 'grip', 'aria-hidden': 'true' }, '⠿'),
    box,
    h('div', { class: 'what' }, h('small', {}, holds)),
    h(
      'div',
      { class: 'row' },
      upDownButtons(screen, by => screen.change(course => moveStep(course.sections, id, by))),
      h('button', removal, 'Remove'),
    ),
  )
  return takesDragged(draggable(line, { kind: 'section', id }), ['section'], dragged =>
    screen.tellChange(course => moveSectionBefore(course, dragged.id, id)),
  )
}
