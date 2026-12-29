import { lstat, mkdir, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'

/** A path inside the data folder that is about to be written. Egret
 * keeps what it records only in the folder it is started with, so a folder on
 * the way that is a link to somewhere outside it, or a file that is itself a
 * link or has a second name elsewhere, is refused, never followed. The
 * folders on the way are made. */
export async function place(data: string, ...parts: string[]): Promise<string> {
  const path = join(data, ...parts), folder = dirname(path)
  await mkdir(data, { recursive: true })
  const root = await realpath(data), outside = (real: string) => { const within = relative(root, real); return within.startsWith('..') || isAbsolute(within) }
  const refuse = (): never => { throw new Error(`${folder} is a link to a place outside the data folder ${data}; Egret writes only inside its data folder`) }
  // Looked at before anything is made: the folders on the way that are there already must lie inside the data folder,
  // so that none is made in some other place a link leads to.
  let there = folder
  while (!await lstat(there).then(() => true, (error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return false; throw error })) there = dirname(there)
  if (outside(await realpath(there))) refuse()
  await mkdir(folder, { recursive: true })
  if (outside(await realpath(folder))) refuse()
  const link = await lstat(path).then(found => found.isSymbolicLink() || (found.isFile() && found.nlink > 1), (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return false
    throw error
  })
  if (link) throw new Error(`${path} is a link; Egret writes only files that are inside its data folder alone`)
  return path
}

/** Makes a folder inside the data folder that must not be there yet. False means it already is. */
export async function claim(data: string, ...parts: string[]): Promise<boolean> {
  // Only the folder itself being there already means false: a file where a folder on the way should be is an error.
  const path = await place(data, ...parts)
  try { await mkdir(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
  return true
}
