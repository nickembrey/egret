/** The files and folders of the course's classes. */
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { countPages } from '../scan/open-scan'
import { refuse } from '../shared/errors'
import { makeNewFolder, unusedName, fileNameFrom, writeWhole, exists } from '../storage/data-folder'
import { coursePath } from '../storage/paths'
import { DOWNLOAD, contentTypeOf } from './content-types'
import { loadCourse, newId, writeCourse } from './outline'
import { classesOf, itemsOf } from './parts'
import type { Course, CourseClass, Item } from './schema'

/** A thing of a class that is kept in `course/`. */
type KeptItem = Extract<Item, { kind: 'file' | 'folder' }>

/** Changes the outline as it now is, for a thing added to a class: that takes nothing from what a
 * screen shows. */
async function addItem(
  data: string,
  classId: string,
  section: string,
  make: (to: CourseClass) => Promise<Item>,
): Promise<Item> {
  const { course } = await loadCourse(data)
  const to = classesOf(course).find(one => one.id === classId)
  if (!to) return refuse('that class is no longer in the course', 404)
  if (!course.sections.some(({ id }) => id === section)) {
    refuse('that section is no longer in the course', 404)
  }
  const item = await make(to)
  to.items.push(item)
  await writeCourse(data, course)
  return item
}

/** The folder a class keeps its files in, made when it first has one and named as the class is
 * then. */
async function folderOfClass(data: string, one: CourseClass): Promise<string> {
  if (one.folder) return one.folder
  const wanted = fileNameFrom(one.title, 'Class')
  do {
    one.folder = await unusedName(data, coursePath(), wanted)
  } while (!(await makeNewFolder(data, ...coursePath(one.folder))))
  return one.folder
}

const withoutEnding = (file: string) => file.replace(/\.[A-Za-z0-9]{1,8}$/, '') || file

export const addFile = (
  data: string,
  classId: string,
  section: string,
  file: string,
  content: Uint8Array,
): Promise<Item> =>
  addItem(data, classId, section, async one => {
    const folder = await folderOfClass(data, one)
    const kept = await unusedName(data, coursePath(folder), fileNameFrom(file, 'file'))
    await writeWhole(data, content, ...coursePath(folder, kept))
    const pages = /\.pdf$/i.test(kept) ? await countPages(content) : undefined
    return {
      id: newId(),
      section,
      kind: 'file',
      name: fileNameFrom(withoutEnding(file), 'File'),
      path: [folder, kept],
      size: content.length,
      ...(pages ? { pages } : {}),
    }
  })

/** An empty folder in a class, which `addFileToFolder` then fills. */
export const addFolder = (
  data: string,
  classId: string,
  section: string,
  wanted: string,
): Promise<Item> =>
  addItem(data, classId, section, async one => {
    const folder = await folderOfClass(data, one)
    const kept = await unusedName(data, coursePath(folder), fileNameFrom(wanted, 'Folder'))
    if (!(await makeNewFolder(data, ...coursePath(folder, kept)))) {
      refuse('a folder of that name was just made; try again')
    }
    return {
      id: newId(),
      section,
      kind: 'folder',
      name: fileNameFrom(wanted, 'Folder'),
      path: [folder, kept],
    }
  })

export const addQuiz = (
  data: string,
  classId: string,
  section: string,
  quiz: string,
): Promise<Item> =>
  addItem(data, classId, section, async () => ({ id: newId(), section, kind: 'quiz', quiz }))

async function itemWithId(data: string, itemId: string): Promise<Item> {
  const { course } = await loadCourse(data)
  return (
    itemsOf(course).find(item => item.id === itemId) ??
    refuse('that is no longer in the course', 404)
  )
}

/** Adds a file to a folder of a class, at its place in the folder. */
export async function addFileToFolder(
  data: string,
  itemId: string,
  within: string,
  content: Uint8Array,
): Promise<void> {
  const item = await itemWithId(data, itemId)
  if (item.kind !== 'folder') return refuse('that is not a folder')
  const parts = within
    .split('/')
    .filter(Boolean)
    .map(part => fileNameFrom(part, 'file'))
  if (!parts.length || parts.length > 20) refuse('say where in the folder the file goes')
  const folder = coursePath(...item.path, ...parts.slice(0, -1))
  await writeWhole(data, content, ...folder, await unusedName(data, folder, parts.at(-1)!))
}

interface FileInFolder {
  /** Its place in the folder, with `/` between its parts. */
  path: string
  size: number
}

/** The files in a folder of a class, its folders' files too. A link is not followed, and what is
 * hidden is passed over. */
async function filesIn(folder: string, before = ''): Promise<FileInFolder[]> {
  const entries = (await readdir(folder, { withFileTypes: true }))
    .filter(entry => !entry.name.startsWith('.'))
    .sort((one, other) => one.name.localeCompare(other.name, undefined, { numeric: true }))
  const files: FileInFolder[] = []
  for (const entry of entries) {
    const at = join(folder, entry.name)
    const path = `${before}${entry.name}`
    if (entry.isDirectory()) files.push(...(await filesIn(at, `${path}/`)))
    else if (entry.isFile()) files.push({ path, size: (await lstat(at)).size })
  }
  return files
}

/** What the outline does not say of a class's things: whether a browser shows a file or saves it,
 * the files of a folder, and what is no longer there. */
interface FileDescription {
  missing?: true
  shown?: boolean
  files?: Array<FileInFolder & { shown: boolean }>
}

/** Every file and folder of the course's classes, by its id in the outline. */
export async function describeFiles(
  data: string,
  course: Course,
): Promise<Record<string, FileDescription>> {
  const kept = itemsOf(course).filter(item => item.kind === 'file' || item.kind === 'folder')
  const described = await Promise.all(
    kept.map(async item => [item.id, await describeFile(data, item)] as const),
  )
  return Object.fromEntries(described)
}

const isShown = (file: string) => contentTypeOf(file) !== DOWNLOAD

async function describeFile(data: string, { kind, path }: KeptItem): Promise<FileDescription> {
  const place = coursePath(...path)
  if (!(await exists(data, ...place))) return { missing: true }
  if (kind === 'file') return { shown: isShown(path[1]!) }
  const files = await filesIn(join(data, ...place))
  return { files: files.map(file => ({ ...file, shown: isShown(file.path) })) }
}

/** A file of a class, or a file inside a folder of one. */
export async function readCourseFile(
  data: string,
  itemId: string,
  inside: string[],
): Promise<{ type: string; body: Buffer }> {
  const item = await itemWithId(data, itemId)
  if (!('path' in item)) return refuse('not found', 404)
  const path = join(data, ...coursePath(...item.path))
  if (item.kind === 'file') {
    if (inside.length) return refuse('not found', 404)
    return { type: contentTypeOf(item.path[1]!), body: await readFile(path) }
  }
  // A file of a folder is given only when the folder's own list has it, so that no other path is
  // read.
  const wanted = inside.join('/')
  if (!(await filesIn(path)).some(file => file.path === wanted)) return refuse('not found', 404)
  return { type: contentTypeOf(wanted), body: await readFile(join(path, ...inside)) }
}
