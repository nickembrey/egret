import { createHash, randomBytes } from 'node:crypto'
import { rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { listQuizSlugs } from '../quiz/files'
import { readableError, refuse } from '../shared/errors'
import { safePath, writeWhole, readIfThere, exists } from '../storage/data-folder'
import { COURSE, coursePath, REMOVED } from '../storage/paths'
import { moveToRemoved } from '../storage/removed'

/** The course an Egret folder holds: its outline, in `course.json`. The outline names what a class
 * has; the things themselves are ordinary files in `course/`, and quizzes stay in `quizzes/`. */
const lineOfAtMost = (most: number) =>
  z
    .string()
    .trim()
    .max(most)
    .refine(text => !/[\r\n]/.test(text), 'a name is one line')

const nameSchema = lineOfAtMost(200).refine(text => text !== '', 'give it a name')

const idSchema = z.string().regex(/^[a-z0-9]{1,24}$/)

const everyItem = { id: idSchema, section: idSchema }

/** Where a thing is kept, as its folder and name inside `course/`. */
const pathSchema = z
  .array(
    z
      .string()
      .min(1)
      .refine(part => part !== '.' && part !== '..' && !/[/\\]/.test(part)),
  )
  .length(2)

/** Links are to pages of the web only: any other kind of address could run something in Egret's
 * page. */
const isWebAddress = (text: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol)
  } catch {
    return false
  }
}

const itemSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...everyItem,
      kind: z.literal('file'),
      name: nameSchema,
      path: pathSchema,
      size: z.number().int().min(0),
      pages: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({ ...everyItem, kind: z.literal('folder'), name: nameSchema, path: pathSchema })
    .strict(),
  z
    .object({
      ...everyItem,
      kind: z.literal('link'),
      name: nameSchema,
      url: z
        .string()
        .trim()
        .max(4_000)
        .refine(isWebAddress, 'a link starts with http:// or https://'),
    })
    .strict(),
  z.object({ ...everyItem, kind: z.literal('quiz'), quiz: z.string().min(1).max(255) }).strict(),
])

const classSchema = z
  .object({
    id: idSchema,
    title: nameSchema,
    about: lineOfAtMost(1_000),
    folder: z.string().optional(),
    items: z.array(itemSchema).max(500),
  })
  .strict()

const courseSchema = z
  .object({
    format: z.literal('egret-course/v1'),
    title: nameSchema,
    sections: z
      .array(z.object({ id: idSchema, name: nameSchema }).strict())
      .min(1, 'a class has at least one section')
      .max(40),
    units: z
      .array(
        z
          .object({ id: idSchema, title: nameSchema, classes: z.array(classSchema).max(400) })
          .strict(),
      )
      .max(200),
    /** The folders of the quiz list. A quiz in none of them stands in the list by itself. */
    folders: z
      .array(
        z
          .object({ id: idSchema, name: nameSchema, quizzes: z.array(z.string().min(1).max(255)) })
          .strict(),
      )
      .max(400),
  })
  .strict()
  .superRefine((course, context) => {
    const problem = (message: string) => context.addIssue({ code: 'custom', message })
    const classes = course.units.flatMap(unit => unit.classes)
    const items = classes.flatMap(one => one.items)
    const ids = [...course.sections, ...course.units, ...classes, ...items, ...course.folders].map(
      one => one.id,
    )
    if (new Set(ids).size !== ids.length) problem('two things in the outline have the same id')
    const names = course.sections.map(section => section.name.toLowerCase())
    if (new Set(names).size !== names.length) problem('two sections have the same name')
    if (items.some(one => !course.sections.some(section => section.id === one.section))) {
      problem('a section that holds something cannot be removed; move what is in it first')
    }
    const filed = course.folders.flatMap(folder => folder.quizzes)
    if (new Set(filed).size !== filed.length) problem('a quiz is in one folder at most')
  })

export type Course = z.infer<typeof courseSchema>

export type CourseClass = z.infer<typeof classSchema>

export type Item = z.infer<typeof itemSchema>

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

export const itemsOf = (course: Course) =>
  course.units.flatMap(unit => unit.classes).flatMap(one => one.items)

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

export const writeCourse = (data: string, course: Course) =>
  writeWhole(data, `${JSON.stringify(checkedCourse(course), null, 2)}\n`, COURSE)

const checkedCourse = (course: unknown): Course => {
  try {
    return courseSchema.parse(course)
  } catch (error) {
    throw readableError(error)
  }
}

/** Saves the outline whole, as a screen that read it in `state` changed it. Where a thing is kept
 * is Egret's to say, so that is taken from the outline as it was: a screen can name, move and
 * remove a file, and add links and quizzes, but can point at no file. What is no longer in the
 * outline is moved to "Removed", with the outline as it was. */
export async function saveCourse(data: string, state: unknown, sent: unknown): Promise<void> {
  const { course: was, state: now } = await loadCourse(data)
  if (state !== now) {
    refuse('the course has changed since this screen was read; nothing was saved', 409)
  }
  const classes = new Map(was.units.flatMap(unit => unit.classes).map(one => [one.id, one]))
  const items = new Map(itemsOf(was).map(one => [one.id, one]))
  const next = checkedCourse(sent)
  const known = new Set([
    ...(await listQuizSlugs(data)),
    ...itemsOf(was).flatMap(one => (one.kind === 'quiz' ? [one.quiz] : [])),
    ...was.folders.flatMap(folder => folder.quizzes),
  ])
  for (const unit of next.units) {
    for (const one of unit.classes) {
      const { folder: _sent, ...rest } = one
      const before = classes.get(one.id)
      Object.assign(one, rest, { folder: before?.folder })
      one.items = one.items.map(thing => {
        const old = items.get(thing.id)
        if (old && old.kind !== thing.kind) {
          return refuse('a thing in the outline cannot become another kind of thing')
        }
        if (thing.kind === 'file' || thing.kind === 'folder') {
          return old
            ? ({ ...old, name: thing.name, section: thing.section } as Item)
            : refuse('a file is added by sending it')
        }
        if (thing.kind === 'quiz' && !known.has(thing.quiz)) {
          return refuse(`there is no quiz ${thing.quiz} in the data folder`)
        }
        return thing
      })
    }
  }
  if (next.folders.some(folder => folder.quizzes.some(quiz => !known.has(quiz)))) {
    refuse('a folder names a quiz that is not in the data folder')
  }
  const kept = new Set(
    [...itemsOf(next), ...next.units, ...next.units.flatMap(unit => unit.classes)].map(
      one => one.id,
    ),
  )
  // A quiz taken out of a class is still in the list of quizzes, so nothing of it is set aside.
  const gone = itemsOf(was).filter(one => !kept.has(one.id) && one.kind !== 'quiz')
  const closed = [...was.units, ...classes.values()].filter(one => !kept.has(one.id))
  if (!gone.length && !closed.length) return writeCourse(data, next)
  const what = closed[0]?.title ?? (gone[0] as Exclude<Item, { kind: 'quiz' }>).name
  await moveToRemoved(
    data,
    what,
    gone.flatMap(one => ('path' in one ? [coursePath(...one.path)] : [])),
    async folder => {
      await writeWhole(data, `${JSON.stringify(was, null, 2)}\n`, REMOVED, folder, COURSE)
      await writeCourse(data, next)
    },
  )
  // The folder of a class that is gone goes too when nothing is left in it.
  for (const one of closed) {
    if (
      'folder' in one &&
      one.folder &&
      !itemsOf(next).some(thing => 'path' in thing && thing.path[0] === one.folder)
    ) {
      await safePath(data, ...coursePath(one.folder))
        .then(rmdir)
        .catch(() => undefined)
    }
  }
}

/** Takes a quiz out of the whole outline. */
export async function removeQuizFromCourse(data: string, slug: string): Promise<void> {
  const { course } = await loadCourse(data)
  for (const unit of course.units) {
    for (const one of unit.classes) {
      one.items = one.items.filter(thing => thing.kind !== 'quiz' || thing.quiz !== slug)
    }
  }
  for (const folder of course.folders) folder.quizzes = folder.quizzes.filter(quiz => quiz !== slug)
  if (await exists(data, COURSE)) await writeCourse(data, course)
}
