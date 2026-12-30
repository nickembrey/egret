/** Finds anything in the course. */
import { classesOf } from '../../src/course/parts'
import type { Item } from '../../src/course/schema'
import { type Child, h } from '../shared/element'
import { addressOfQuiz, classesWithQuiz, courseNow } from './course-now'

const MOST_SHOWN = 60

interface Hit {
  address: string
  title: string
  where: string
}

/** Every place in the course that has all the words typed, with where it is. */
export function searchResults(text: string): Child {
  const words = text.toLowerCase().split(/\s+/)
  const has: HasWords = (...said) => {
    const all = said.join('\n').toLowerCase()
    return words.every(word => all.includes(word))
  }
  const hits = [...unitsWith(has), ...classesWith(has), ...quizzesWith(has)]
  if (!hits.length) return h('p', { class: 'quiet' }, 'Nothing in the course has those words.')
  return hits
    .slice(0, MOST_SHOWN)
    .map(({ address, title, where }) =>
      h('a', { class: 'hit', href: address }, h('span', {}, title), h('small', {}, where)),
    )
}

type HasWords = (...said: string[]) => boolean

const unitsWith = (has: HasWords): Hit[] =>
  courseNow().course.units.flatMap(({ id, title }, place) =>
    has(title) ? [{ address: `#u/${id}`, title, where: `Unit ${place + 1}` }] : [],
  )

const classesWith = (has: HasWords): Hit[] =>
  classesOf(courseNow().course).flatMap(({ id, title, about, items }, place) => {
    const address = `#c/${id}`
    const itself = has(title, about) ? [{ address, title, where: `Class ${place + 1}` }] : []
    const inside = items.flatMap(item => partsWith(has, item, `class ${place + 1}`))
    return [...itself, ...inside.map(hit => ({ address, ...hit }))]
  })

/** A thing of a class, and the files in it when it is a folder. A quiz is found by itself. */
function partsWith(has: HasWords, item: Item, inClass: string): Omit<Hit, 'address'>[] {
  if (item.kind === 'quiz') return []
  const { course, contents } = courseNow()
  const section = course.sections.find(({ id }) => id === item.section)!.name
  const itself = item.kind === 'link' ? item.url : item.path[1]!
  const files = (contents[item.id]?.files ?? []).filter(({ path }) => has(path))
  return [
    ...(has(item.name, itself) ? [{ title: item.name, where: `${section}, ${inClass}` }] : []),
    ...files.map(({ path }) => ({ title: path, where: `in ${item.name}, ${inClass}` })),
  ]
}

const quizzesWith = (has: HasWords): Hit[] =>
  courseNow()
    .quizzes.filter(({ title, words = '' }) => has(title, words))
    .map(({ slug, title }) => ({
      address: addressOfQuiz(slug),
      title,
      where: ['Quiz', ...classesWithQuiz(slug)].join(', '),
    }))
