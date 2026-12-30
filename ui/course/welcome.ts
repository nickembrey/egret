/** The start of a course that has nothing in it yet. */
import { nameForm } from '../shared/controls'
import { type Child, h } from '../shared/element'
import type { CourseScreen } from './course-screen'
import { newId } from './outline-changes'

export const welcome = (screen: CourseScreen): Child => [
  h('h1', {}, 'Build your course'),
  h(
    'p',
    {},
    'Start with a unit, then add the classes in it. Each class holds its slides, readings, quizzes and whatever else you give it.',
  ),
  nameForm('Name of the first unit', 'Add the unit', async title => {
    const unit = { id: newId(), title, classes: [] }
    await screen.change(course => course.units.push(unit))
    location.hash = `#u/${unit.id}`
  }),
  h(
    'p',
    { class: 'quiet' },
    'Or start with a quiz: ',
    h('a', { href: '#q' }, 'go to the list of quizzes'),
    '.',
  ),
]
