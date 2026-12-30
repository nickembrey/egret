/** A course as the screens of Egret's page build it. */
import type { TestContext } from 'node:test'
import type { Course, CourseClass, Item } from '../../src/course/schema'
import type { CourseForScreen } from '../../src/web/answers/course'
import { openEgret } from './server'

export const bytes = (text: string): Uint8Array => new Uint8Array(Buffer.from(text))

const emptyClass = (title: string, index: number): CourseClass => ({
  id: `c${index + 1}`,
  title,
  about: '',
  items: [],
})

/** Egret with a course of one unit, which has an empty class for each title: `c1`, `c2` and so on.
 */
export async function openCourse(t: TestContext, ...titles: string[]) {
  const egret = await openEgret(t)
  const shown = () => egret.get<CourseForScreen>('api/course')
  /** The outline as it is now with a change made to it, as a screen sends it. */
  const changed = async (change: (course: Course) => void) => {
    const { course, fingerprint } = await shown()
    change(course)
    return { course, fingerprint }
  }
  const save = async (change: (course: Course) => void) =>
    egret.post<CourseForScreen>('api/course', await changed(change))
  await save(course => {
    course.title = 'Made-up course'
    course.units.push({ id: 'u1', title: 'First', classes: titles.map(emptyClass) })
  })
  return {
    egret,
    data: egret.data,
    shown,
    changed,
    save,
    /** Saves a change of the outline that is not taken. */
    saveInVain: async (change: (course: Course) => void) =>
      egret.refusal('api/course', await changed(change)),
    /** Adds a file to a section of the first class. */
    addFile: (name: string, content: Uint8Array, section = 'reading') =>
      egret.post<CourseForScreen>(addressToAdd(name, section), content),
  }
}

/** Where a file for a section of the first class is sent. */
export const addressToAdd = (name: string, section: string): string =>
  `api/course/files?${new URLSearchParams({ class: 'c1', section, name })}`

/** The things of one of the course's classes, the first when none is named. */
export const itemsOfClass = ({ course }: { course: Course }, place = 0): Item[] =>
  course.units[0]!.classes[place]!.items
