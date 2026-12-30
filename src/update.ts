import { spawn } from 'node:child_process'
import { access, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, join, normalize, relative } from 'node:path'
import { unzipSync } from 'fflate'
import { branchesOf, copyNamed, filesOf, newestOf, type Commit } from './github'
import {
  chosen,
  COMMIT,
  FIRST,
  folderOf,
  kept,
  ORIGIN,
  readJson,
  writeJson,
  type Origin,
} from './versions'

/** A version as it is shown: where it came from, when that is known. */
export interface Version {
  id: string
  copy: string | null
  branch: string | null
  commit: string | null
  title: string | null
  committed: string | null
}
/** What the starter told this version when it started it. */
export interface Started {
  first: string
  running: string
  trouble: string
}

const short = (commit: string) => commit.slice(0, 7)
/** In one line: the branch, the copy and the commit of a version. */
export const said = (version: Version): string =>
  version.branch === null
    ? `the version first installed${version.commit ? `, commit ${short(version.commit)}` : ''}`
    : `${version.branch} of github.com/${version.copy}, commit ${short(version.commit!)} of ${version.committed!.slice(0, 10)}: ${version.title}`

/** Runs a command to its end and fails with the end of what it printed. */
function run(
  command: string,
  args: string[],
  folder: string,
  minutes: number,
  more: Record<string, string> = {},
): Promise<void> {
  // What npm told the program it may have been started by is not for another npm in another folder.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !/^(npm_|EGRET_(FIRST|VERSION|TROUBLE)$|NODE_ENV$|NODE_CHANNEL)/i.test(name),
    ),
  )
  // The npm meant is the one that came with the Node.js this runs on.
  const child = spawn(command, args, {
    cwd: folder,
    env: { ...env, ...more, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter) },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: minutes * 60_000,
    killSignal: 'SIGKILL',
  })
  let printed = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      printed = (printed + text).slice(-1500)
    })
  }
  return new Promise((resolve, reject) => {
    child.on('error', (error: NodeJS.ErrnoException) =>
      reject(
        error.code === 'ENOENT' && command === 'npm'
          ? new Error('npm was not found; install Node.js from nodejs.org, which brings it')
          : error,
      ),
    )
    child.on('close', (code, signal) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              signal
                ? `it was stopped after ${minutes} minutes`
                : printed.trim() || `it ended with code ${code}`,
            ),
          ),
    )
  })
}

/** Updating Egret from a copy of its code on GitHub. Nothing here happens unless the instructor
 * asks. A version is made whole in a folder of its own beside the others before anything else
 * changes; the data folder is only looked at. */
export function updater(data: string, { first, running, trouble }: Started) {
  const at = (...parts: string[]) => join(first, '.versions', ...parts)
  const copyRecord = at('copy.json')
  let step: string | null = null

  /** An update writes only in Egret's own folder. One kept inside the data folder would have it
   * write there. */
  async function apart(): Promise<void> {
    const within = relative(await realpath(data).catch(() => data), await realpath(first))
    if (!within.startsWith('..') && !isAbsolute(within)) {
      throw new Error(
        "Egret's own folder is inside the data folder, which an update never changes; move it out",
      )
    }
  }

  async function version(id: string): Promise<Version> {
    const origin = await readJson<Origin>(join(folderOf(first, id), ORIGIN))
    if (id !== FIRST && origin) return { id, ...origin }
    // GitHub writes the commit into this file of the zip files it makes; in a working copy it is
    // still to be filled in.
    const commit = (
      await readFile(join(folderOf(first, id), 'commit.txt'), 'utf8').catch(() => '')
    ).trim()
    return {
      id,
      copy: null,
      branch: null,
      commit: COMMIT.test(commit) ? commit : null,
      title: null,
      committed: null,
    }
  }
  /** The copy Egret is updated from: the one the instructor chose, or else the one named by the
   * version first installed. */
  async function copy(): Promise<string | null> {
    const own = (await readJson<{ repository?: unknown }>(join(first, 'package.json')))?.repository
    return (
      (await readJson<{ copy: string }>(copyRecord))?.copy ??
      (typeof own === 'string' ? copyNamed(own.replace(/^github:/, '')) : null)
    )
  }
  async function useCopy(said: string): Promise<string> {
    const named = copyNamed(said)
    await apart()
    await mkdir(at(), { recursive: true })
    await writeJson(copyRecord, { copy: named })
    return named
  }
  const from = async () =>
    (await copy()) ??
    (() => {
      throw new Error('say first which copy on GitHub Egret is updated from')
    })()

  /** Whether a version starts and can read the data folder, as that version itself says. It is
   * asked before it is used. */
  const check = (folder: string) =>
    run(
      process.execPath,
      [join(folder, 'dist', 'program.mjs'), 'check', '--data', data],
      folder,
      2,
    ).catch((error: Error) => {
      throw new Error(`This version cannot be used here.\n${error.message}`)
    })

  async function make(wanted: Origin): Promise<void> {
    const folder = at(wanted.commit)
    const fresh = at(`${wanted.commit}.new`)
    await apart()
    await mkdir(at(), { recursive: true })
    if (
      await access(folder).then(
        () => true,
        () => false,
      )
    ) {
      step = 'Checking that it starts'
      await check(folder)
      return writeJson(join(folder, ORIGIN), wanted)
    }
    // Versions that are neither running nor the one before go now, and so does what an update cut
    // short left behind.
    const { current, previous } = await chosen(first)
    const stay = [current, previous, running]
    for (const id of await kept(first)) {
      if (id !== FIRST && !stay.includes(id)) await rm(at(id), { recursive: true, force: true })
    }
    await rm(fresh, { recursive: true, force: true })
    try {
      step = 'Downloading it from GitHub'
      const files = Object.entries(unzipSync(await filesOf(wanted.copy, wanted.commit)))
        // GitHub puts everything in one folder named for the commit.
        .map(([name, bytes]) => [name.slice(name.indexOf('/') + 1), bytes] as const)
        .filter(([name]) => name && !name.endsWith('/'))
      for (const [name] of files) {
        if (isAbsolute(name) || normalize(name).startsWith('..') || name.includes('\\')) {
          throw new Error(`the download names a file outside its folder: ${name}`)
        }
      }
      const own = files.find(([name]) => name === 'package.json')
      if (
        !own ||
        (JSON.parse(Buffer.from(own[1]).toString('utf8')) as { name?: unknown }).name !== 'egret'
      ) {
        throw new Error(`${wanted.branch} of ${wanted.copy} does not hold Egret`)
      }
      for (const [name, bytes] of files) {
        await mkdir(dirname(join(fresh, name)), { recursive: true })
        await writeFile(join(fresh, name), bytes)
      }
      step = 'Installing the packages it is made with'
      await run(
        'npm',
        ['ci', '--include=dev', '--engine-strict', '--no-audit', '--no-fund'],
        fresh,
        15,
      ).catch((error: Error) => {
        throw new Error(`The packages of this version could not be installed.\n${error.message}`)
      })
      step = 'Building it'
      await run('npm', ['run', 'build'], fresh, 5).catch((error: Error) => {
        throw new Error(`This version could not be built.\n${error.message}`)
      })
      step = 'Checking that it starts'
      await check(fresh)
      await writeJson(join(fresh, ORIGIN), wanted)
      await rename(fresh, folder)
    } catch (error) {
      await rm(fresh, { recursive: true, force: true })
      throw error
    }
  }

  return {
    async state() {
      const own = await version(running)
      return {
        running: own,
        others: await Promise.all((await kept(first)).filter(id => id !== running).map(version)),
        previous: (await chosen(first)).previous,
        copy: await copy(),
        step,
        trouble,
      }
    },
    copy,
    useCopy,
    branches: async () => branchesOf(await from()),
    newest: async (branch: string): Promise<Commit> => newestOf(await from(), branch),
    /** Makes the version shown to the instructor: that commit, and only while it is still the
     * newest of that branch of that copy. A commit alone would not do, since GitHub gives those of
     * other people's copies under the same address. */
    async prepare(copyShown: string, branch: string, commit: string): Promise<void> {
      if (step !== null) throw new Error('another version is being fetched already')
      step = 'Asking GitHub for it'
      try {
        if (copyShown !== (await from())) {
          throw new Error('the copy on GitHub was changed since this was shown; look again')
        }
        const newest = await newestOf(copyShown, branch)
        if (newest.commit !== commit) {
          throw new Error(`${branch} has changed on GitHub since this was shown; look again`)
        }
        await make({ copy: copyShown, branch, ...newest })
      } finally {
        step = null
      }
    },
    /** Makes sure of a version kept here before it takes this one's place. */
    async usable(id: string): Promise<void> {
      if (id === running) throw new Error('that version is running already')
      if (!(await kept(first)).includes(id)) throw new Error('that version is not on this computer')
      await check(folderOf(first, id))
    },
  }
}
export type Updater = ReturnType<typeof updater>
