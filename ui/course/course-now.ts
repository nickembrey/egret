/** The course as it was last read, and where things are in it. */
import { classesOf } from '../../src/course/parts'
import type { ListedQuiz } from '../../src/course/quiz-list'
import type { CourseClass, Item } from '../../src/course/schema'
import type { CourseForScreen } from '../../src/web/answers/course'
import { memory } from '../memory'
import { ask } from '../shared/server'

/** The course on the screens of the course, which show nothing before it is read. */
export const courseNow = (): CourseForScreen => memory.course!

const folder = document.getElementById('where')!

export async function readCourse(): Promise<void> {
  memory.course = await ask<CourseForScreen>('/api/course')
  folder.textContent = IN_EXAMPLE ? 'Example' : memory.course.data
}

/** Whether the header says which folder this is, which it does once the course has been read. */
export const isFolderShown = (): boolean => folder.textContent !== ''

export function forgetLastClassIfGone(): void {
  if (memory.course && memory.lastClass && !placeOfClass(memory.lastClass)) memory.lastClass = null
}

type Unit = CourseForScreen['course']['units'][number]

/** Where a class stands: its unit, and its number, counted through the whole course. */
export function placeOfClass(
  id: string,
): { unit: Unit; one: CourseClass; number: number } | undefined {
  const { course } = courseNow()
  const classes = classesOf(course)
  const place = classes.findIndex(one => one.id === id)
  if (place < 0) return undefined
  const one = classes[place]!
  return { unit: course.units.find(unit => unit.classes.includes(one))!, one, number: place + 1 }
}

/** A unit as it is headed: with its number, unless the instructor's own name for it says one. */
export function unitHeading(unit: Unit, between = ' · '): string {
  if (/^unit\b/i.test(unit.title)) return unit.title
  return `Unit ${courseNow().course.units.indexOf(unit) + 1}${between}${unit.title}`
}

export const quizCalled = (slug: string): ListedQuiz | undefined =>
  courseNow().quizzes.find(quiz => quiz.slug === slug)

export const isQuiz = (item: Item, slug: string): boolean =>
  item.kind === 'quiz' && item.quiz === slug

/** The classes that a quiz is in, each as `class 3`. */
export const classesWithQuiz = (slug: string): string[] =>
  classesOf(courseNow().course).flatMap((one, place) =>
    one.items.some(item => isQuiz(item, slug)) ? [`class ${place + 1}`] : [],
  )

export const addressOfQuiz = (slug: string): string => `#e/${encodeURIComponent(slug)}`
