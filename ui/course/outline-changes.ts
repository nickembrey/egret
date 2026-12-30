/** Changes to a course's outline, each made on a copy of it that is then saved. */
import { classesOf, itemsOf } from '../../src/course/parts'
import type { Course, CourseClass, Item } from '../../src/course/schema'

export const newId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(8))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')

export const classIn = (course: Course, id: string): CourseClass =>
  classesOf(course).find(one => one.id === id)!

export const unitIn = (course: Course, id: string): Course['units'][number] =>
  course.units.find(unit => unit.id === id)!

/** Moves a class to the place before another. */
export function moveClassBefore(course: Course, id: string, before: string): void {
  if (id === before) return
  const one = takeClass(course, id)
  const unit = course.units.find(({ classes }) => classes.some(other => other.id === before))!
  putBefore(unit.classes, one, before)
}

/** Moves a class to the end of a unit. */
export function moveClassToUnit(course: Course, id: string, unit: string): void {
  const one = takeClass(course, id)
  unitIn(course, unit).classes.push(one)
}

function takeClass(course: Course, id: string): CourseClass {
  const { classes } = course.units.find(unit => unit.classes.some(one => one.id === id))!
  return takeOut(classes, id)
}

/** Moves a thing to a class, a section, or the place before another thing. */
export function moveItem(
  course: Course,
  id: string,
  { to, section, before }: { to?: string; section?: string; before?: string },
): void {
  if (id === before) return
  const from = classesOf(course).find(one => one.items.some(item => item.id === id))!
  const item = takeOut(from.items, id)
  if (section) item.section = section
  const { items } = classesOf(course).find(one => one.id === to) ?? from
  if (before) putBefore(items, item, before)
  else items.push(item)
}

export function renameItem(course: Course, id: string, name: string): void {
  const item = itemsOf(course).find(one => one.id === id)! as Exclude<Item, { kind: 'quiz' }>
  item.name = name
}

export function removeItem(course: Course, id: string): void {
  for (const one of classesOf(course)) one.items = one.items.filter(item => item.id !== id)
}

/** Puts a quiz in a folder of the list of quizzes, and in no other; in none when `to` is no folder.
 */
export function moveQuiz(course: Course, slug: string, to: string | null): void {
  for (const folder of course.folders) {
    folder.quizzes = folder.quizzes.filter(quiz => quiz !== slug)
  }
  course.folders.find(folder => folder.id === to)?.quizzes.push(slug)
}

export function moveSectionBefore(course: Course, id: string, before: string): void {
  putBefore(course.sections, takeOut(course.sections, id), before)
}

interface Named {
  id: string
}

function takeOut<One extends Named>(list: One[], id: string): One {
  const at = list.findIndex(one => one.id === id)
  return list.splice(at, 1)[0]!
}

/** Puts one before another, or at the end when the other is not there. */
function putBefore<One extends Named>(list: One[], one: One, before: string): void {
  const at = list.findIndex(other => other.id === before)
  list.splice(at < 0 ? list.length : at, 0, one)
}

/** Moves one of a list past the next one that `counts`, up (-1) or down (1). */
export function moveStep<One extends Named>(
  list: One[],
  id: string,
  by: 1 | -1,
  counts: (one: One) => boolean = () => true,
): void {
  const at = list.findIndex(one => one.id === id)
  let to = at + by
  while (list[to] && !counts(list[to]!)) to += by
  if (list[to]) list.splice(to, 0, ...list.splice(at, 1))
}
