import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type Commit, fetchBranches, fetchNewestCommit, parseCopyName } from './github'
import { checkVersion, makeVersion, type Place, requireApart } from './make-version'
import { versionInfo } from './version-info'
import {
  FIRST,
  installedVersions,
  readChosenVersion,
  readJson,
  saveChosenVersion,
  versionFolder,
  writeJson,
} from './versions'

export type Updater = ReturnType<typeof createUpdater>

/** The updater of a version that the starter started, which tells it so in its environment. A
 * version started by itself has none. */
export function updaterUnderStarter(data: string): Updater | null {
  const { EGRET_FIRST: first, EGRET_VERSION: running, EGRET_TROUBLE: trouble } = process.env
  if (!first) return null
  return createUpdater({ data, first, running: running ?? FIRST }, trouble ?? '')
}

/** Updating Egret from a copy of its code on GitHub. Nothing here happens unless the instructor
 * asks. `trouble` is why another version was not started, when the starter just tried one. */
export function createUpdater(place: Place, trouble = '') {
  const { data, first, running } = place
  let step: string | null = null

  const requireCopy = async (): Promise<string> => {
    const copy = await copyUpdatedFrom(first)
    if (copy === null) throw new Error('say first which copy on GitHub Egret is updated from')
    return copy
  }

  return {
    async state() {
      const ids = await installedVersions(first)
      return {
        running: await versionInfo(first, running),
        others: await Promise.all(
          ids.filter(id => id !== running).map(id => versionInfo(first, id)),
        ),
        previous: (await readChosenVersion(first)).previous,
        copy: await copyUpdatedFrom(first),
        step,
        trouble,
      }
    },

    async useCopy(said: string): Promise<string> {
      const copy = parseCopyName(said)
      await requireApart(place)
      await mkdir(dirname(copyRecord(first)), { recursive: true })
      await writeJson(copyRecord(first), { copy })
      return copy
    },

    branches: async () => fetchBranches(await requireCopy()),

    newest: async (branch: string): Promise<Commit> =>
      fetchNewestCommit(await requireCopy(), branch),

    /** Makes the version shown to the instructor: that commit, and only while it is still the
     * newest of that branch of that copy. A commit alone would not do, since GitHub gives those of
     * other people's copies under the same address. */
    async prepare(copyShown: string, branch: string, commit: string): Promise<void> {
      if (step !== null) throw new Error('another version is being fetched already')
      step = 'Asking GitHub for it'
      try {
        if (copyShown !== (await requireCopy())) {
          throw new Error('the copy on GitHub was changed since this was shown; look again')
        }
        const newest = await fetchNewestCommit(copyShown, branch)
        if (newest.commit !== commit) {
          throw new Error(`${branch} has changed on GitHub since this was shown; look again`)
        }
        await makeVersion(place, { copy: copyShown, branch, ...newest }, now => {
          step = now
        })
      } finally {
        step = null
      }
    },

    /** Makes sure of a version kept here before it takes this one's place. */
    async usable(id: string): Promise<void> {
      if (id === running) throw new Error('that version is running already')
      if (!(await installedVersions(first)).includes(id)) {
        throw new Error('that version is not on this computer')
      }
      await checkVersion(versionFolder(first, id), data)
    },

    /** Chooses a version made here, for when Egret is started next. */
    async useFromNowOn(id: string): Promise<void> {
      const { current } = await readChosenVersion(first)
      await saveChosenVersion(first, { current: id, previous: current })
    },
  }
}

const copyRecord = (first: string) => join(first, '.versions', 'copy.json')

/** The copy Egret is updated from: the one the instructor chose, or else the one named by the
 * version first installed. */
async function copyUpdatedFrom(first: string): Promise<string | null> {
  const chosen = await readJson<{ copy: string }>(copyRecord(first))
  if (chosen) return chosen.copy
  const about = await readJson<{ repository?: unknown }>(join(first, 'package.json'))
  const named = about?.repository
  return typeof named === 'string' ? parseCopyName(named.replace(/^github:/, '')) : null
}
