/** The versions of Egret on this computer, and which of them is in use. */
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Where Egret's versions are kept. The version first installed is Egret's own folder. Each one
 * fetched since has a folder of its own under `.versions` in there, named by its commit. None of
 * this is in the data folder. */
export const FIRST = 'first'

export const COMMIT = /^[0-9a-f]{40}$/

export const versionFolder = (first: string, id: string) =>
  id === FIRST ? first : join(first, '.versions', id)

/** Where a fetched version came from, kept in its folder. */
export interface Origin {
  copy: string
  branch: string
  commit: string
  title: string
  committed: string
}

export const ORIGIN = 'egret-origin.json'

const nullIfNotThere = (error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return null
  throw error
}

export async function readJson<T>(path: string): Promise<T | null> {
  const text = await readFile(path, 'utf8').catch(nullIfNotThere)
  return text === null ? null : (JSON.parse(text) as T)
}

/** Written beside its place and moved into it, so the file is always whole. */
export async function writeJson(path: string, value: unknown): Promise<void> {
  const fresh = `${path}.${process.pid}.new`
  await writeFile(fresh, `${JSON.stringify(value, null, 2)}\n`)
  await rename(fresh, path)
}

/** The version that runs, and the one that ran before it. */
interface Chosen {
  current: string
  previous: string | null
}

const chosenPath = (first: string) => join(first, '.versions', 'chosen.json')

export const readChosenVersion = async (first: string): Promise<Chosen> =>
  (await readJson<Chosen>(chosenPath(first))) ?? { current: FIRST, previous: null }

export const saveChosenVersion = (first: string, now: Chosen) => writeJson(chosenPath(first), now)

/** Every version on this computer that is whole: a version gets its commit's name only once it is
 * built. */
export async function installedVersions(first: string): Promise<string[]> {
  return [
    FIRST,
    ...((await readdir(join(first, '.versions')).catch(nullIfNotThere)) ?? []).filter(name =>
      COMMIT.test(name),
    ),
  ]
}
