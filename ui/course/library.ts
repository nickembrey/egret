/** The list of quizzes: every quiz of the course, in the folders the instructor made for them,
 * whichever classes they are in. */
import type { Course } from '../../src/course/schema'
import { memory } from '../memory'
import { buttonThatAsks, nameForm } from '../shared/controls'
import { draggable, takesDragged } from '../shared/dragging'
import { type Child, h } from '../shared/element'
import { chooseButton } from '../shared/files'
import { send } from '../shared/server'
import { inOrder } from '../shared/wording'
import { fileTaker } from './add-files'
import { newQuizForm } from './add-to-section'
import { picker, upDownButtons } from './controls'
import { classesWithQuiz, courseNow, quizCalled } from './course-now'
import type { CourseScreen } from './course-screen'
import { quizLine } from './item-line'
import { moveQuiz, moveStep, newId } from './outline-changes'

type Folder = Course['folders'][number]

export function library(screen: CourseScreen): Child {
  const { folders } = courseNow().course
  const add = (name: string) =>
    screen.change(course => {
      course.folders.push({ id: newId(), name, quizzes: [] })
      memory.openPart = null
    })
  return [
    h(
      'div',
      { class: 'row ends' },
      h('h1', {}, 'All quizzes'),
      screen.opener('add-folder', 'New folder'),
    ),
    memory.openPart === 'add-folder' &&
      nameForm('What is the folder called?', 'Make the folder', add),
    addQuizzesCard(screen),
    folders.map(folder => folderCard(screen, folder)),
    looseQuizzes(screen),
  ]
}

function addQuizzesCard(screen: CourseScreen): HTMLElement {
  const take = fileTaker(screen, null)
  const card = h(
    'div',
    { class: 'card', 'data-drop': true },
    h(
      'div',
      { class: 'row' },
      newQuizForm(),
      h(
        'span',
        { class: 'row' },
        chooseButton('Add a quiz folder', { webkitdirectory: true }, given => take(() => given)),
        chooseButton('Add a zip file', { accept: '.zip', multiple: true }, given =>
          take(() => given),
        ),
        h('span', { class: 'quiet' }, 'or drop them here'),
      ),
    ),
  )
  return screen.takesFiles(card, take)
}

function folderCard(screen: CourseScreen, folder: Folder): HTMLElement {
  const part = `folder-${folder.id}`
  const card = h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'row ends' },
      h('h2', {}, folder.name),
      screen.opener(part, 'Edit', { 'aria-label': `Edit the folder ${folder.name}` }),
    ),
    memory.openPart === part && folderForm(screen, folder),
    folder.quizzes.length
      ? quizLines(screen, folder.quizzes)
      : h('p', { class: 'quiet' }, 'Nothing yet. Drag a quiz here.'),
  )
  return takesDragged(card, ['quiz'], ({ id }) =>
    screen.tellChange(course => moveQuiz(course, id, folder.id)),
  )
}

function folderForm(screen: CourseScreen, { id, name }: Folder): HTMLElement {
  const rename = (typed: string) =>
    screen.change(course => {
      course.folders.find(folder => folder.id === id)!.name = typed
      memory.openPart = null
    })
  const remove = () =>
    void screen.tellChange(course => {
      course.folders = course.folders.filter(folder => folder.id !== id)
      memory.openPart = null
    })
  return h(
    'div',
    { class: 'under row' },
    nameForm('Its name', 'Rename', rename, { value: name }),
    upDownButtons(screen, by => screen.change(course => moveStep(course.folders, id, by))),
    h('button', { class: 'plain', onclick: remove }, 'Remove the folder, keep its quizzes'),
  )
}

/** The quizzes in no folder. */
function looseQuizzes(screen: CourseScreen): Child {
  const { course, quizzes } = courseNow()
  const filed = new Set(course.folders.flatMap(folder => folder.quizzes))
  const loose = quizzes.map(({ slug }) => slug).filter(slug => !filed.has(slug))
  if (!loose.length && quizzes.length) return null
  const nothing = 'No quizzes yet. Write one, or drop a quiz folder here.'
  const card = h(
    'section',
    { class: 'card' },
    course.folders.length > 0 && h('h2', {}, 'In no folder'),
    loose.length ? quizLines(screen, loose) : h('p', { class: 'quiet' }, nothing),
  )
  return takesDragged(card, ['quiz'], ({ id }) =>
    screen.tellChange(next => moveQuiz(next, id, null)),
  )
}

function quizLines(screen: CourseScreen, slugs: string[]): HTMLElement[] {
  const title = (slug: string) => quizCalled(slug)?.title ?? slug
  return [...slugs]
    .sort((one, other) => inOrder(title(one), title(other)))
    .map(slug => {
      const classes = classesWithQuiz(slug)
      const where = classes.length ? `in ${classes.join(', ')}` : 'in no class'
      const menu = () => quizMenu(screen, slug)
      return draggable(quizLine(screen, { key: slug, slug, menu, where }), {
        kind: 'quiz',
        id: slug,
      })
    })
}

function quizMenu(screen: CourseScreen, slug: string): Child {
  const { folders } = courseNow().course
  const options = folders.map(({ id, name }): [string, string] => [id, name])
  const now = folders.find(folder => folder.quizzes.includes(slug))?.id ?? ''
  const copy = async () => {
    await send('/api/quizzes', { copy: slug })
    await screen.drawAnew()
  }
  const remove = async () => {
    await send(`/api/quizzes/${encodeURIComponent(slug)}/remove`, {})
    await screen.drawAnew()
  }
  const question =
    'Take this quiz out of the course and move it to the “Removed” folder? Papers already made of it stay.'
  return [
    folders.length > 0 &&
      picker(screen, 'Folder', { options: [['', 'None'], ...options], now }, to =>
        screen.change(course => moveQuiz(course, slug, to)),
      ),
    h('button', { onclick: () => void screen.tell(copy) }, 'Make a copy'),
    buttonThatAsks('Remove', { question, yes: 'Remove the quiz' }, remove),
  ]
}
