/** The course an Egret folder holds: its outline, in `course.json`. The outline names what a class
 * has; the things themselves are ordinary files in `course/`, and quizzes stay in `quizzes/`. */
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { readableError } from '../shared/errors'
import { exists, readIfThere, writeWhole } from '../storage/data-folder'
import { COURSE } from '../storage/paths'
import { type Course, type CourseClass, courseSchema, type Item } from './schema'

export const newId = () => randomBytes(8).toString('hex')

const EMPTY_COURSE: Course = {
  format: 'egret-course/v1',
  title: 'My course',
  units: [],
  folders: [],
  sections: ['Slides', 'Reading', 'Handouts', 'Labs', 'Quizzes'].map(name => ({
    id: name.toLowerCase(),
    name,
  })),
}

export const classesOf = (course: Course): CourseClass[] =>
  course.units.flatMap(unit => unit.classes)

export const itemsOf = (course: Course): Item[] => classesOf(course).flatMap(one => one.items)

/** The outline as it is in the folder, and the `state` that stands for it. A folder with none yet
 * has an empty one. */
export async function loadCourse(data: string): Promise<{ course: Course; state: string }> {
  const text = (await readIfThere(join(data, COURSE))) ?? ''
  const state = createHash('sha256').update(text).digest('hex')
  if (text === '') return { course: structuredClone(EMPTY_COURSE), state }
  try {
    return { course: courseSchema.parse(JSON.parse(text)), state }
  } catch (error) {
    throw new Error(
      `the course's outline, course.json, cannot be read: ${readableError(error).message}`,
    )
  }
}

export const writeCourse = (data: string, course: Course): Promise<void> =>
  writeWhole(data, courseAsText(checkedCourse(course)), COURSE)

export const courseAsText = (course: Course): string => `${JSON.stringify(course, null, 2)}\n`

/** An outline, if what is given is one. */
export function checkedCourse(course: unknown): Course {
  try {
    return courseSchema.parse(course)
  } catch (error) {
    throw readableError(error)
  }
}

/** Takes a quiz out of the whole outline. */
export async function removeQuizFromCourse(data: string, slug: string): Promise<void> {
  const { course } = await loadCourse(data)
  for (const one of classesOf(course)) {
    one.items = one.items.filter(item => item.kind !== 'quiz' || item.quiz !== slug)
  }
  for (const folder of course.folders) folder.quizzes = folder.quizzes.filter(quiz => quiz !== slug)
  if (await exists(data, COURSE)) await writeCourse(data, course)
}
