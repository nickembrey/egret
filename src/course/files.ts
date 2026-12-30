/** The files and folders of the course's classes. */
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pagesIn } from '../scan/open-scan'
import { refuse } from '../shared/errors'
import { claim, free, named, put, there } from '../storage/data-folder'
import { coursePath } from '../storage/paths'
import { DOWNLOAD, shownAs } from './content-types'
import { type Course, type Item, itemsOf, loadCourse, type Meeting, newId, write } from './outline'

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
    one.folder = await free(data, coursePath(), wanted)
  } while (!(await claim(data, ...coursePath(one.folder))))
  return one.folder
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
    const kept = await free(data, coursePath(folder), named(file, 'file'))
    await put(data, content, ...coursePath(folder, kept))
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
    const kept = await free(data, coursePath(folder), named(wanted, 'Folder'))
    if (!(await claim(data, ...coursePath(folder, kept)))) {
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
  const folder = coursePath(...one.path, ...parts.slice(0, -1))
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
interface Contents {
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
          const holds: Contents = !(await there(data, ...coursePath(...one.path)))
            ? { missing: true }
            : one.kind === 'file'
              ? { shown: shown(one.path[1]!) }
              : {
                  files: (await within(join(data, ...coursePath(...one.path)))).map(file => ({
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

export async function courseFile(
  data: string,
  wanted: string,
  inside: string[],
): Promise<{ type: string; body: Buffer }> {
  const one = await itemAt(data, wanted)
  if (!('path' in one)) return refuse('not found', 404)
  const folder = join(data, ...coursePath(...one.path))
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
