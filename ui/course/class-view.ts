/** A class: what is in each of its sections. */
import type { Course, CourseClass } from '../../src/course/schema'
import { memory } from '../memory'
import { takesDragged } from '../shared/dragging'
import { type Child, h } from '../shared/element'
import { addToSection } from './add-to-section'
import { fileTaker } from './add-files'
import { classForm } from './class-form'
import { classItem } from './class-item'
import { courseNow, placeOfClass, unitHeading } from './course-now'
import type { CourseScreen } from './course-screen'
import { moveItem } from './outline-changes'
import { sectionsForm } from './sections-form'

export function classView(screen: CourseScreen, id: string): Child {
  const place = placeOfClass(id)
  if (!place) {
    return [
      h('h1', {}, 'This class is no longer in the course'),
      h('p', {}, h('a', { href: '#q' }, 'All quizzes')),
    ]
  }
  const { unit, one, number } = place
  return [
    h(
      'div',
      { class: 'row ends' },
      h('a', { class: 'quiet', href: `#u/${unit.id}` }, unitHeading(unit)),
      h(
        'span',
        { class: 'row' },
        screen.opener('class', 'Edit this class'),
        screen.opener('sections', 'Choose the sections'),
      ),
    ),
    h('h1', {}, `Class ${number}: ${one.title}`),
    one.about && h('p', { class: 'quiet about' }, one.about),
    memory.openPart === 'class' && classForm(screen, unit, one),
    memory.openPart === 'sections' && sectionsForm(screen),
    courseNow().course.sections.map(section => sectionCard(screen, one, section)),
  ]
}

function sectionCard(
  screen: CourseScreen,
  one: CourseClass,
  section: Course['sections'][number],
): HTMLElement {
  const items = one.items.filter(item => item.section === section.id)
  const part = `add-${section.id}`
  const place = { class: one.id, section: section.id }
  const take = fileTaker(screen, place)
  const card = h(
    'section',
    { class: 'card', 'data-drop': true },
    h(
      'div',
      { class: 'row ends' },
      h('h2', {}, section.name),
      screen.opener(part, 'Add', { 'aria-label': `Add to ${section.name}` }),
    ),
    memory.openPart === part && addToSection(screen, one, place, take),
    items.length
      ? items.map(item => classItem(screen, one, item))
      : h('p', { class: 'quiet' }, 'Nothing yet. Drop files here.'),
  )
  screen.takesFiles(card, take)
  return takesDragged(card, ['item'], ({ id }) =>
    screen.tellChange(course => moveItem(course, id, { to: one.id, section: section.id })),
  )
}
