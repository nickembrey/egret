import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { isNotThere } from './shared/errors'
import { COURSE, FOLDER_VERSION, REMOVED } from './storage/paths'

/** The text of a file, or null when there is none. */
export async function readIfThere(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isNotThere(error)) return null
    throw error
  }
}

/** What this Egret can read of a data folder. A later Egret that keeps something in a way this one
 * would misread or damage raises the number and writes it to the folder's `folder.json` as `{
 * "needs": <number> }`. No Egret yet has had to, so a folder without that file needs 1. */
const READS = 1

/** Refuses a data folder that only a later Egret can read, before anything in it is read or
 * changed. */
export async function readable(data: string): Promise<void> {
  const text = await readIfThere(join(data, FOLDER_VERSION))
  if (text === null) return
  let needs: unknown
  try {
    needs = (JSON.parse(text) as { needs?: unknown } | null)?.needs
  } catch {
    needs = undefined
  }
  if (!Number.isInteger(needs)) {
    throw new Error(
      `${join(data, FOLDER_VERSION)} does not say which Egret can read this folder; nothing was changed`,
    )
  }
  if ((needs as number) > READS) {
    throw new Error(
      `a later Egret has used the data folder ${data} and keeps it in a way this one cannot read; nothing was changed`,
    )
  }
}

/** A path inside the data folder that is about to be written. Egret
 * keeps what it records only in the folder it is started with, so a folder on
 * the way that is a link to somewhere outside it, or a file that is itself a
 * link or has a second name elsewhere, is refused, never followed. The
 * folders on the way are made. */
export async function place(data: string, ...parts: string[]): Promise<string> {
  const path = join(data, ...parts)
  const folder = dirname(path)
  await mkdir(data, { recursive: true })
  const root = await realpath(data)
  const outside = (real: string) => {
    const within = relative(root, real)
    return within.startsWith('..') || isAbsolute(within)
  }
  const refuse = (): never => {
    throw new Error(
      `${folder} is a link to a place outside the data folder ${data}; Egret writes only inside its data folder`,
    )
  }
  // Looked at before anything is made: the folders on the way that are there already must lie
  // inside the data folder, so that none is made in some other place a link leads to.
  let there = folder
  while (
    !(await lstat(there).then(
      () => true,
      (error: unknown) => {
        if (isNotThere(error)) return false
        throw error
      },
    ))
  ) {
    there = dirname(there)
  }
  if (outside(await realpath(there))) refuse()
  await mkdir(folder, { recursive: true })
  if (outside(await realpath(folder))) refuse()
  const link = await lstat(path).then(
    found => found.isSymbolicLink() || (found.isFile() && found.nlink > 1),
    (error: unknown) => {
      if (isNotThere(error)) return false
      throw error
    },
  )
  if (link) {
    throw new Error(
      `${path} is a link; Egret writes only files that are inside its data folder alone`,
    )
  }
  return path
}

/** Makes a folder inside the data folder that must not be there yet. False means it already is. */
export async function claim(data: string, ...parts: string[]): Promise<boolean> {
  // Only the folder itself being there already means false: a file where a folder on the way should
  // be is an error.
  const path = await place(data, ...parts)
  try {
    await mkdir(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
  return true
}

/** Writes a file inside the data folder whole: beside its place first, then moved into it. */
export async function put(
  data: string,
  content: string | Uint8Array,
  ...parts: string[]
): Promise<void> {
  const path = await place(data, ...parts)
  const folder = parts.slice(0, -1)
  // Its first place is one where nothing is: a file of the instructor's own can have any name.
  const fresh = await place(data, ...folder, await free(data, folder, `${parts.at(-1)}.new`))
  await writeFile(fresh, content)
  await rename(fresh, path)
}

/** Whether anything is at a path inside the data folder, a link included. */
export const there = (data: string, ...parts: string[]): Promise<boolean> =>
  lstat(join(data, ...parts)).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false
      throw error
    },
  )

/** A name for a file or folder made from text: what no system takes in a name is left out, and it
 * is kept short. */
export function named(text: string, otherwise: string): string {
  let name = text
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
  // The ending of a file's name is kept when the name is shortened.
  const ending = /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? ''
  let stem = [...name.slice(0, name.length - ending.length)]
  while (Buffer.byteLength(stem.join('') + ending) > 180) stem = stem.slice(0, -1)
  name = stem.join('').trimEnd() + ending
  return name || otherwise
}

/** The first of `name`, `name 2`, `name 3` and so on that is not there yet in a folder of the data
 * folder. A folder on a disk that does not tell capitals from small letters says itself what is
 * there. */
export async function free(data: string, folder: string[], name: string): Promise<string> {
  const ending = /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? ''
  const stem = name.slice(0, name.length - ending.length)
  for (let count = 1; ; count++) {
    const tried = count === 1 ? name : `${stem} ${count}${ending}`
    if (!(await there(data, ...folder, tried))) return tried
  }
}

/** Moves things of the data folder into a new folder in its "Removed" folder, named by the time and
 * what they were. Every place is looked at before anything is moved; `then` runs between the two,
 * and may put the outline as it was there as `course.json`. What is no longer there is passed over.
 */
export async function setAside(
  data: string,
  what: string,
  moved: string[][],
  then: (folder: string) => Promise<void> = async () => undefined,
  now = new Date(),
): Promise<string> {
  const two = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`
  const folder = await free(data, [REMOVED], `${stamp} ${named(what, 'removed')}`)
  const moves: [string, string][] = []
  const taken = new Set<string>([COURSE])
  for (const parts of moved) {
    if (!(await there(data, ...parts))) continue
    const from = await place(data, ...parts)
    const last = parts.at(-1)!
    let name = last
    for (let count = 2; taken.has(name.toLowerCase()); count++) name = `${count} ${last}`
    taken.add(name.toLowerCase())
    moves.push([from, await place(data, REMOVED, folder, name)])
  }
  await then(folder)
  for (const [from, to] of moves) await rename(from, to)
  return folder
}
