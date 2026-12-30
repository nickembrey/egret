/** A file, folder, link or quiz of a class. */
import { classesOf } from '../../src/course/parts'
import type { CourseClass, Item } from '../../src/course/schema'
import { memory } from '../memory'
import { buttonThatAsks, nameForm } from '../shared/controls'
import { draggable, takesDragged } from '../shared/dragging'
import { type Child, h } from '../shared/element'
import { addressOfFile } from '../shared/server'
import { counted, sizeInWords } from '../shared/wording'
import { numbered, picker, upDownButtons } from './controls'
import { courseNow } from './course-now'
import type { CourseScreen } from './course-screen'
import { itemLine, quizLine } from './item-line'
import { classIn, moveItem, moveStep, removeItem, renameItem } from './outline-changes'

/** The line of one thing. Another thing dropped on it goes before it. */
export function classItem(screen: CourseScreen, one: CourseClass, item: Item): HTMLElement {
  const line = lineOf(screen, item, () => itemMenu(screen, one, item))
  const place = { to: one.id, section: item.section, before: item.id }
  return takesDragged(draggable(line, { kind: 'item', id: item.id }), ['item'], ({ id }) =>
    screen.tellChange(course => moveItem(course, id, place)),
  )
}

function lineOf(screen: CourseScreen, item: Item, menu: () => Child): HTMLElement {
  const key = item.id
  if (item.kind === 'quiz') return quizLine(screen, { key, slug: item.quiz, menu })
  if (item.kind === 'link') {
    const address = { href: item.url, target: '_blank', rel: 'noopener noreferrer' }
    const about = new URL(item.url).host
    return itemLine(screen, { key, tag: 'Link', name: h('a', address, item.name), about, menu })
  }
  const { missing } = courseNow().contents[item.id] ?? {}
  if (missing) {
    const tag = item.kind === 'folder' ? 'Folder' : 'File'
    const gone = `It is no longer at course/${item.path.join('/')}`
    const about = h('span', { class: 'error' }, gone)
    return itemLine(screen, { key, tag, name: item.name, about, menu })
  }
  return itemLine(screen, { key, ...(item.kind === 'folder' ? folder(item) : file(item)), menu })
}

const addressOf = ({ id }: Item) => `/files/course/${id}`

function file(item: Item & { kind: 'file' }) {
  const [, name = ''] = item.path
  const isShown = courseNow().contents[item.id]?.shown
  return {
    tag: (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? 'File').toUpperCase(),
    name: fileLink({ address: addressOf(item), file: name, isShown }, item.name),
    about: item.pages ? counted(item.pages, 'page', 'pages') : sizeInWords(item.size),
  }
}

function folder(item: Item & { kind: 'folder' }) {
  const files = courseNow().contents[item.id]?.files ?? []
  const links = files.map(({ path, shown }) => {
    const parts = path.split('/')
    const address = `${addressOf(item)}/${parts.map(encodeURIComponent).join('/')}`
    return h('li', {}, fileLink({ address, file: parts.at(-1)!, isShown: shown }, path))
  })
  return {
    tag: 'Folder',
    name: h('details', {}, h('summary', {}, item.name), h('ul', {}, links)),
    about: counted(files.length, 'file', 'files'),
  }
}

/** A link that opens a file, or saves it when a browser does not show its kind. */
function fileLink(
  { address, file: name, isShown }: { address: string; file: string; isShown?: boolean },
  words: string,
): HTMLElement {
  const how = isShown ? { target: '_blank' } : { download: name }
  return h('a', { href: addressOfFile(address), ...how }, words)
}

/** What else can be done with a thing: rename it, move it or remove it. */
function itemMenu(screen: CourseScreen, one: CourseClass, item: Item): Child {
  const { course: now } = courseNow()
  const inSameSection = ({ section }: Item) => section === item.section
  return [
    item.kind !== 'quiz' && renameForm(screen, item.id, item.name),
    picker(
      screen,
      'Section',
      { options: now.sections.map(({ id, name }) => [id, name]), now: item.section },
      section => screen.change(course => moveItem(course, item.id, { section })),
    ),
    picker(screen, 'Class', { options: numbered(classesOf(now)), now: one.id }, to =>
      screen.change(course => moveItem(course, item.id, { to })),
    ),
    upDownButtons(screen, by =>
      screen.change(course => moveStep(classIn(course, one.id).items, item.id, by, inSameSection)),
    ),
    removeButton(screen, item),
  ]
}

const renameForm = (screen: CourseScreen, id: string, value: string): HTMLElement =>
  nameForm(
    'Its name',
    'Rename',
    name =>
      screen.change(course => {
        renameItem(course, id, name)
        memory.openPart = null
      }),
    { value },
  )

/** A quiz is only taken out of the class, so that is not asked about. */
function removeButton(screen: CourseScreen, { kind, id }: Item): HTMLElement {
  if (kind === 'quiz') {
    const takeOut = () => void screen.tellChange(course => removeItem(course, id))
    return h('button', { class: 'plain', onclick: takeOut }, 'Take out of this class')
  }
  const question = kind === 'link' ? 'Remove this link?' : 'Move it to the “Removed” folder?'
  return buttonThatAsks('Remove', { question, yes: 'Remove' }, () =>
    screen.change(course => removeItem(course, id)),
  )
}
