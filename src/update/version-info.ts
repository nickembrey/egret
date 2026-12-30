/** What is told of a version: its branch, its commit and when that was made. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { COMMIT, FIRST, ORIGIN, type Origin, readJson, versionFolder } from './versions'

/** A version as it is shown: where it came from, when that is known. */
export interface Version {
  id: string
  copy: string | null
  branch: string | null
  commit: string | null
  title: string | null
  committed: string | null
}

/** In one line: the branch, the copy and the commit of a version. */
export function describeVersion({ copy, branch, commit, title, committed }: Version): string {
  const short = commit?.slice(0, 7)
  if (branch === null) return `the version first installed${short ? `, commit ${short}` : ''}`
  return `${branch} of github.com/${copy}, commit ${short} of ${committed!.slice(0, 10)}: ${title}`
}

export async function versionInfo(first: string, id: string): Promise<Version> {
  const folder = versionFolder(first, id)
  const origin = await readJson<Origin>(join(folder, ORIGIN))
  if (id !== FIRST && origin) return { id, ...origin }
  // GitHub writes the commit into this file of the zip files it makes; in a working copy it is
  // still to be filled in.
  const commit = (await readFile(join(folder, 'commit.txt'), 'utf8').catch(() => '')).trim()
  return {
    id,
    copy: null,
    branch: null,
    commit: COMMIT.test(commit) ? commit : null,
    title: null,
    committed: null,
  }
}
