import { createHash, randomBytes } from 'node:crypto'
import { lstat, readFile, readdir, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { z } from 'zod'
import { refuse } from './asked'
import { claim, free, named, place, put, setAside, there } from './folder'
import { listQuizSlugs } from './printing'
import { plainly, SLUG } from './quiz'

/** The course an Egret folder holds: its outline, in `course.json`. The outline names what a class
 * has; the things themselves are ordinary files in `course/`, and quizzes stay in `quizzes/`. */
const line = (most: number) =>
  z
    .string()
    .trim()
    .max(most)
    .refine(text => !/[\r\n]/.test(text), 'a name is one line')
const name = line(200).refine(text => text !== '', 'give it a name')
const id = z.string().regex(/^[a-z0-9]{1,24}$/)
const common = { id, section: id }
/** Where a thing is kept, as its folder and name inside `course/`. */
const path = z
  .array(
    z
      .string()
      .min(1)
      .refine(part => part !== '.' && part !== '..' && !/[/\\]/.test(part)),
  )
  .length(2)
/** Links are to pages of the web only: any other kind of address could run something in Egret's
 * page. */
export const webAddress = (text: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol)
  } catch {
    return false
  }
}
const item = z.discriminatedUnion('kind', [
  z
    .object({
      ...common,
      kind: z.literal('file'),
      name,
      path,
      size: z.number().int().min(0),
      pages: z.number().int().min(1).optional(),
    })
    .strict(),
  z.object({ ...common, kind: z.literal('folder'), name, path }).strict(),
  z
    .object({
      ...common,
      kind: z.literal('link'),
      name,
      url: z
        .string()
        .trim()
        .max(4_000)
        .refine(webAddress, 'a link starts with http:// or https://'),
    })
    .strict(),
  z.object({ ...common, kind: z.literal('quiz'), quiz: z.string().min(1).max(255) }).strict(),
])
const meeting = z
  .object({
    id,
    title: name,
    about: line(1_000),
    folder: z.string().optional(),
    items: z.array(item).max(500),
  })
  .strict()
const outline = z
  .object({
    format: z.literal('egret-course/v1'),
    title: name,
    sections: z
      .array(z.object({ id, name }).strict())
      .min(1, 'a class has at least one section')
      .max(40),
    units: z
      .array(z.object({ id, title: name, classes: z.array(meeting).max(400) }).strict())
      .max(200),
    /** The folders of the quiz list. A quiz in none of them stands in the list by itself. */
    folders: z
      .array(z.object({ id, name, quizzes: z.array(z.string().min(1).max(255)) }).strict())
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
export type Course = z.infer<typeof outline>
export type Meeting = z.infer<typeof meeting>
export type Item = z.infer<typeof item>

export const newId = () => randomBytes(8).toString('hex')
const START: Course = {
  format: 'egret-course/v1',
  title: 'My course',
  units: [],
  folders: [],
  sections: ['Slides', 'Reading', 'Handouts', 'Labs', 'Quizzes'].map(name => ({
    id: name.toLowerCase(),
    name,
  })),
}

const itemsOf = (course: Course) =>
  course.units.flatMap(unit => unit.classes).flatMap(one => one.items)

/** The outline as it is in the folder, and the `state` that stands for it. A folder with none yet
 * has an empty one. */
export async function loadCourse(data: string): Promise<{ course: Course; state: string }> {
  const text = await readFile(join(data, 'course.json'), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return ''
      throw error
    },
  )
  const state = createHash('sha256').update(text).digest('hex')
  if (text === '') return { course: structuredClone(START), state }
  try {
    return { course: outline.parse(JSON.parse(text)), state }
  } catch (error) {
    throw new Error(`the course's outline, course.json, cannot be read: ${plainly(error).message}`)
  }
}
const write = (data: string, course: Course) =>
  put(data, `${JSON.stringify(checked(course), null, 2)}\n`, 'course.json')
const checked = (course: unknown): Course => {
  try {
    return outline.parse(course)
  } catch (error) {
    throw plainly(error)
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
  const next = checked(sent)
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
  if (!gone.length && !closed.length) return write(data, next)
  const what = closed[0]?.title ?? (gone[0] as Exclude<Item, { kind: 'quiz' }>).name
  await setAside(
    data,
    what,
    gone.flatMap(one => ('path' in one ? [['course', ...one.path]] : [])),
    async folder => {
      await put(data, `${JSON.stringify(was, null, 2)}\n`, 'Removed', folder, 'course.json')
      await write(data, next)
    },
  )
  // The folder of a class that is gone goes too when nothing is left in it.
  for (const one of closed) {
    if (
      'folder' in one &&
      one.folder &&
      !itemsOf(next).some(thing => 'path' in thing && thing.path[0] === one.folder)
    ) {
      await place(data, 'course', one.folder)
        .then(rmdir)
        .catch(() => undefined)
    }
  }
}

/** Changes the outline as it now is, for a thing added to a class: that takes nothing from what a
 * screen shows. */
async function added(
  data: string,
  meetingId: string,
  section: string,
  make: (one: Meeting, course: Course) => Promise<Item>,
): Promise<Item> {
  const { course } = await loadCourse(data)
  const one = course.units.flatMap(unit => unit.classes).find(found => found.id === meetingId)
  if (!one) return refuse('that class is no longer in the course', 404)
  if (!course.sections.some(found => found.id === section)) {
    refuse('that section is no longer in the course', 404)
  }
  const thing = await make(one, course)
  one.items.push(thing)
  await write(data, course)
  return thing
}

/** The folder a class keeps its files in, made when it first has one and named as the class is
 * then. */
async function folderOf(data: string, one: Meeting): Promise<string> {
  if (one.folder) return one.folder
  const wanted = named(one.title, 'Class')
  do {
    one.folder = await free(data, ['course'], wanted)
  } while (!(await claim(data, 'course', one.folder)))
  return one.folder
}

/** How many pages a PDF has, when it can be opened. */
async function pagesIn(file: Uint8Array): Promise<number | undefined> {
  try {
    const pdf = await getDocument({ data: new Uint8Array(file), verbosity: 0 }).promise
    const pages = pdf.numPages
    await pdf.loadingTask.destroy()
    return pages
  } catch {
    return undefined
  }
}

const called = (file: string) => file.replace(/\.[A-Za-z0-9]{1,8}$/, '') || file

export const addFile = (
  data: string,
  meetingId: string,
  section: string,
  file: string,
  content: Uint8Array,
): Promise<Item> =>
  added(data, meetingId, section, async one => {
    const folder = await folderOf(data, one)
    const kept = await free(data, ['course', folder], named(file, 'file'))
    await put(data, content, 'course', folder, kept)
    const pages = /\.pdf$/i.test(kept) ? await pagesIn(content) : undefined
    return {
      id: newId(),
      section,
      kind: 'file',
      name: named(called(file), 'File'),
      path: [folder, kept],
      size: content.length,
      ...(pages ? { pages } : {}),
    }
  })

/** An empty folder in a class, which `addInto` then fills. */
export const addFolder = (
  data: string,
  meetingId: string,
  section: string,
  wanted: string,
): Promise<Item> =>
  added(data, meetingId, section, async one => {
    const folder = await folderOf(data, one)
    const kept = await free(data, ['course', folder], named(wanted, 'Folder'))
    if (!(await claim(data, 'course', folder, kept))) {
      refuse('a folder of that name was just made; try again')
    }
    return {
      id: newId(),
      section,
      kind: 'folder',
      name: named(wanted, 'Folder'),
      path: [folder, kept],
    }
  })

export const addQuiz = (
  data: string,
  meetingId: string,
  section: string,
  quiz: string,
): Promise<Item> =>
  added(data, meetingId, section, async () => ({ id: newId(), section, kind: 'quiz', quiz }))

const itemAt = async (data: string, wanted: string): Promise<Item> =>
  itemsOf((await loadCourse(data)).course).find(one => one.id === wanted) ??
  refuse('that is no longer in the course', 404)

/** Adds a file to a folder of a class, at its place in the folder. */
export async function addInto(
  data: string,
  wanted: string,
  within: string,
  content: Uint8Array,
): Promise<void> {
  const one = await itemAt(data, wanted)
  if (one.kind !== 'folder') return refuse('that is not a folder')
  const parts = within
    .split('/')
    .filter(Boolean)
    .map(part => named(part, 'file'))
  if (!parts.length || parts.length > 20) refuse('say where in the folder the file goes')
  const folder = ['course', ...one.path, ...parts.slice(0, -1)]
  await put(data, content, ...folder, await free(data, folder, parts.at(-1)!))
}

/** The files in a folder of a class, its folders' files too, by their places in it. A link is not
 * followed. */
async function within(folder: string, before = ''): Promise<{ path: string; size: number }[]> {
  const found: { path: string; size: number }[] = []
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((one, other) =>
    String(one.name).localeCompare(String(other.name), undefined, { numeric: true }),
  )) {
    const at = `${before}${entry.name}`
    if (String(entry.name).startsWith('.')) continue
    if (entry.isDirectory()) {
      found.push(...(await within(join(folder, String(entry.name)), `${at}/`)))
    } else if (entry.isFile()) {
      found.push({ path: at, size: Number((await lstat(join(folder, String(entry.name)))).size) })
    }
  }
  return found
}

/** What the outline does not say of a class's things, by their ids: whether a browser shows a file
 * or saves it, the files of a folder, and what is no longer there. */
export interface Contents {
  missing?: true
  shown?: boolean
  files?: { path: string; size: number; shown: boolean }[]
}
export async function contents(data: string, course: Course): Promise<Record<string, Contents>> {
  return Object.fromEntries(
    (
      await Promise.all(
        itemsOf(course).map(async one => {
          if (!('path' in one)) return []
          const shown = (file: string) => shownAs(file) !== DOWNLOAD
          const holds: Contents = !(await there(data, 'course', ...one.path))
            ? { missing: true }
            : one.kind === 'file'
              ? { shown: shown(one.path[1]!) }
              : {
                  files: (await within(join(data, 'course', ...one.path))).map(file => ({
                    ...file,
                    shown: shown(file.path),
                  })),
                }
          return [[one.id, holds] as const]
        }),
      )
    ).flat(),
  )
}

/** What a browser may show of a class's files: PDFs, pictures and plain text, each as only that.
 * Everything else, a web page or an SVG picture included, is a download, so that no file added to a
 * class can act as Egret's page. */
const SHOWN: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ...Object.fromEntries(
    'txt md csv tsv log json c h cc cpp hpp cxx ino py java js ts css sql sh r m tex yml yaml'
      .split(' ')
      .map(ending => [ending, 'text/plain; charset=utf-8']),
  ),
}
export const DOWNLOAD = 'application/octet-stream'
export const shownAs = (file: string): string => {
  const ending = /\.([a-z0-9]+)$/.exec(file.toLowerCase())?.[1] ?? ''
  return Object.hasOwn(SHOWN, ending) ? SHOWN[ending]! : DOWNLOAD
}

export async function courseFile(
  data: string,
  wanted: string,
  inside: string[],
): Promise<{ type: string; body: Buffer }> {
  const one = await itemAt(data, wanted)
  if (!('path' in one)) return refuse('not found', 404)
  const folder = join(data, 'course', ...one.path)
  const rest = inside.join('/')
  // A file of a folder is given only when the folder's own list has it, so that no other path is
  // read.
  if (
    one.kind === 'folder' ? !(await within(folder)).some(file => file.path === rest) : inside.length
  ) {
    return refuse('not found', 404)
  }
  return {
    type: shownAs(rest || one.path[1]!),
    body: await readFile(one.kind === 'folder' ? join(folder, ...inside) : folder),
  }
}

/** Takes a quiz out of the whole outline. */
export async function forgetQuiz(data: string, slug: string): Promise<void> {
  const { course } = await loadCourse(data)
  for (const unit of course.units) {
    for (const one of unit.classes) {
      one.items = one.items.filter(thing => thing.kind !== 'quiz' || thing.quiz !== slug)
    }
  }
  for (const folder of course.folders) folder.quizzes = folder.quizzes.filter(quiz => quiz !== slug)
  if (await there(data, 'course.json')) await write(data, course)
}
export const isSlug = (text: unknown): text is string => typeof text === 'string' && SLUG.test(text)
