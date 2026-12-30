/** The data folder: what is read there, and how it is written safely. Every file of the instructor
 * is in it, and Egret writes nowhere else. */
import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { isNotThere } from '../shared/errors'
import { FOLDER_VERSION } from './paths'

/** What this Egret can read of a data folder. A later Egret that keeps something in a way this one
 * would misread or damage raises the number and writes it to the folder's `folder.json` as `{
 * "needs": <number> }`. No Egret yet has had to, so a folder without that file needs 1. */
const READS_FORMAT = 1

/** Refuses a data folder that only a later Egret can read, before anything in it is read or
 * changed. */
export async function refuseNewerFolder(data: string): Promise<void> {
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
  if ((needs as number) > READS_FORMAT) {
    throw new Error(
      `a later Egret has used the data folder ${data} and keeps it in a way this one cannot read; nothing was changed`,
    )
  }
}

/** The text of a file, or null when there is none. */
export async function readIfThere(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isNotThere(error)) return null
    throw error
  }
}

/** Whether anything is at a path inside the data folder, a link included. */
export const exists = (data: string, ...parts: string[]): Promise<boolean> =>
  lstat(join(data, ...parts)).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false
      throw error
    },
  )

/** A path inside the data folder that is about to be written. Egret
 * keeps what it records only in the folder it is started with, so a folder on
 * the way that is a link to somewhere outside it, or a file that is itself a
 * link or has a second name elsewhere, is refused, never followed. The
 * folders on the way are made. */
export async function safePath(data: string, ...parts: string[]): Promise<string> {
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
export async function makeNewFolder(data: string, ...parts: string[]): Promise<boolean> {
  // Only the folder itself being there already means false: a file where a folder on the way should
  // be is an error.
  const path = await safePath(data, ...parts)
  try {
    await mkdir(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
  return true
}

/** Writes a file inside the data folder whole: beside its place first, then moved into it. */
export async function writeWhole(
  data: string,
  content: string | Uint8Array,
  ...parts: string[]
): Promise<void> {
  const path = await safePath(data, ...parts)
  const folder = parts.slice(0, -1)
  // Its first place is one where nothing is: a file of the instructor's own can have any name.
  const fresh = await safePath(
    data,
    ...folder,
    await unusedName(data, folder, `${parts.at(-1)}.new`),
  )
  await writeFile(fresh, content)
  await rename(fresh, path)
}

/** A name for a file or folder made from text: what no system takes in a name is left out, and it
 * is kept short. */
export function fileNameFrom(text: string, otherwise: string): string {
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
export async function unusedName(data: string, folder: string[], name: string): Promise<string> {
  const ending = /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? ''
  const stem = name.slice(0, name.length - ending.length)
  for (let count = 1; ; count++) {
    const tried = count === 1 ? name : `${stem} ${count}${ending}`
    if (!(await exists(data, ...folder, tried))) return tried
  }
}
