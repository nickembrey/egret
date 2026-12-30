/** What can be put in a section: files, a folder, a link, a quiz of the list, or a new quiz. */
import type { CourseClass, Item } from '../../src/course/schema'
import { memory } from '../memory'
import { LEFT_ALONE, nameForm } from '../shared/controls'
import { type Child, h } from '../shared/element'
import { chooseButton } from '../shared/files'
import { send } from '../shared/server'
import { attempt } from '../shared/work'
import type { InClass, TakeFiles } from './add-files'
import { picker } from './controls'
import { addressOfQuiz, courseNow } from './course-now'
import type { CourseScreen } from './course-screen'
import { classIn, newId } from './outline-changes'

export function addToSection(
  screen: CourseScreen,
  one: CourseClass,
  place: InClass,
  take: TakeFiles,
): HTMLElement {
  const add = (item: NewItem) =>
    screen.change(course => {
      const added = { id: newId(), section: place.section, ...item }
      classIn(course, place.class).items.push(added)
      memory.openPart = null
    })
  return h(
    'div',
    { class: 'adding' },
    h(
      'p',
      { class: 'row' },
      chooseButton('Choose files', { primary: true, multiple: true }, given => take(() => given)),
      chooseButton('Choose a folder', { webkitdirectory: true }, given => take(() => given)),
      h('span', { class: 'quiet' }, 'or drop them here'),
    ),
    linkForm(add),
    h(
      'div',
      { class: 'row' },
      h('strong', {}, 'A quiz'),
      quizPicker(screen, one, add),
      newQuizForm(place),
    ),
  )
}

type NewItem =
  Omit<Item & { kind: 'link' }, 'id' | 'section'> | Omit<Item & { kind: 'quiz' }, 'id' | 'section'>

function linkForm(add: (link: NewItem) => Promise<void>): HTMLElement {
  const address = h('input', {
    type: 'text',
    placeholder: 'https://',
    'aria-label': 'The address of the link',
    ...LEFT_ALONE,
  })
  const name = h('input', {
    type: 'text',
    placeholder: 'What to call it',
    'aria-label': 'What to call the link',
  })
  const said = h('span')
  const submit = attempt(said, () => {
    const url = webAddress(address.value.trim())
    return add({ kind: 'link', url, name: name.value.trim() || new URL(url).host })
  })
  return h(
    'form',
    { class: 'row', onsubmit: submit },
    h('strong', {}, 'A link'),
    address,
    name,
    h('button', {}, 'Add the link'),
    said,
  )
}

/** What was typed as the address of a page of the web. */
function webAddress(typed: string): string {
  if (!typed) throw new Error('Type or paste the address first.')
  const address = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`
  if (!/^https?:\/\/[^/]/i.test(address) || !URL.canParse(address)) {
    throw new Error('A link starts with http:// or https://.')
  }
  return address
}

/** A list of the quizzes that are not in the class yet. */
function quizPicker(
  screen: CourseScreen,
  { items }: CourseClass,
  add: (quiz: NewItem) => Promise<void>,
): Child {
  const here = new Set(items.map(item => (item.kind === 'quiz' ? item.quiz : null)))
  const others = courseNow().quizzes.filter(({ slug }) => !here.has(slug))
  if (!others.length) return null
  const quizzes = others.map(({ slug, title }): [string, string] => [slug, title])
  const options: [string, string][] = [['', 'Choose one'], ...quizzes]
  return picker(screen, 'from your list', { options, now: '' }, async quiz => {
    if (quiz) await add({ kind: 'quiz', quiz })
  })
}

/** Makes a new quiz, in a class or only in the list, and opens it to be written. */
export const newQuizForm = (place?: InClass): HTMLElement =>
  nameForm(
    'Title of a new quiz',
    'Write a new quiz',
    async title => {
      const { slug } = await send<{ slug: string }>('/api/quizzes', { title, ...place })
      memory.openPart = null
      memory.course = null
      location.hash = addressOfQuiz(slug)
    },
    { takesCursor: false },
  )
