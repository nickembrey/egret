/** Finds, fetches and changes versions of Egret. */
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

/** The updater of a version that the starter started, which tells it so in its environment. A
 * version started by itself has none. */
export function updaterUnderStarter(data: string): Updater | null {
  const { EGRET_FIRST: first, EGRET_VERSION: running, EGRET_TROUBLE: trouble } = process.env
  if (!first) return null
  return new Updater({ data, first, running: running ?? FIRST }, trouble)
}

/** What the screen of versions is told. */
export type UpdaterState = Awaited<ReturnType<Updater['state']>>

/** Updates Egret from a copy of its code on GitHub. Nothing here happens unless the instructor
 * asks. */
export class Updater {
  readonly #place: Place
  readonly #trouble: string
  /** What is being done to make a version, while one is made. */
  #step: string | null = null

  /** `trouble` is why another version was not started, when the starter just tried one. */
  constructor(place: Place, trouble = '') {
    this.#place = place
    this.#trouble = trouble
  }

  async state() {
    const { first, running } = this.#place
    const others = (await installedVersions(first)).filter(id => id !== running)
    return {
      running: await versionInfo(first, running),
      others: await Promise.all(others.map(id => versionInfo(first, id))),
      previous: (await readChosenVersion(first)).previous,
      copy: await copyUpdatedFrom(first),
      step: this.#step,
      trouble: this.#trouble,
    }
  }

  async useCopy(said: string): Promise<string> {
    const copy = parseCopyName(said)
    const record = copyRecord(this.#place.first)
    await requireApart(this.#place)
    await mkdir(dirname(record), { recursive: true })
    await writeJson(record, { copy })
    return copy
  }

  async #copy(): Promise<string> {
    const copy = await copyUpdatedFrom(this.#place.first)
    if (copy === null) throw new Error('say first which copy on GitHub Egret is updated from')
    return copy
  }

  async branches() {
    return fetchBranches(await this.#copy())
  }

  async newest(branch: string): Promise<Commit> {
    return fetchNewestCommit(await this.#copy(), branch)
  }

  /** Makes the version shown to the instructor: that commit, and only while it is still the
   * newest of that branch of that copy. A commit alone would not do, since GitHub gives those of
   * other people's copies under the same address. */
  async prepare(copyShown: string, branch: string, commit: string): Promise<void> {
    if (this.#step !== null) throw new Error('another version is being fetched already')
    this.#step = 'Asking GitHub for it'
    try {
      if (copyShown !== (await this.#copy())) {
        throw new Error('the copy on GitHub was changed since this was shown; look again')
      }
      const newest = await fetchNewestCommit(copyShown, branch)
      if (newest.commit !== commit) {
        throw new Error(`${branch} has changed on GitHub since this was shown; look again`)
      }
      await makeVersion(this.#place, { copy: copyShown, branch, ...newest }, step => {
        this.#step = step
      })
    } finally {
      this.#step = null
    }
  }

  /** Makes sure of a version kept here before it takes this one's place. */
  async usable(id: string): Promise<void> {
    const { data, first, running } = this.#place
    if (id === running) throw new Error('that version is running already')
    if (!(await installedVersions(first)).includes(id)) {
      throw new Error('that version is not on this computer')
    }
    await checkVersion(versionFolder(first, id), data)
  }

  /** Chooses a version made here, for when Egret is started next. */
  async useFromNowOn(id: string): Promise<void> {
    const { first } = this.#place
    const { current } = await readChosenVersion(first)
    await saveChosenVersion(first, { current: id, previous: current })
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
