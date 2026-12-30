/** The course an Egret folder holds: its outline, in `course.json`. The outline names what a class
 * has; the things themselves are ordinary files in `course/`, and quizzes stay in `quizzes/`. */
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { readableError } from '../shared/errors'
import { fingerprintOf } from '../shared/fingerprint'
import { exists, readIfThere, writeWhole } from '../storage/data-folder'
import { COURSE } from '../storage/paths'
import { classesOf } from './parts'
import { type Course, courseSchema } from './schema'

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

/** The outline as it is in the folder, and its fingerprint. A folder with none yet
 * has an empty one. */
export async function loadCourse(data: string): Promise<{ course: Course; fingerprint: string }> {
  const text = (await readIfThere(join(data, COURSE))) ?? ''
  const fingerprint = fingerprintOf(text)
  if (text === '') return { course: structuredClone(EMPTY_COURSE), fingerprint }
  try {
    return { course: courseSchema.parse(JSON.parse(text)), fingerprint }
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
