/** Makes a version fetched from GitHub ready to run, in a folder of its own beside the others.
 * Nothing else changes before it is whole, and the data folder is only looked at. */
import { access, mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, normalize, relative } from 'node:path'
import { unzipSync } from 'fflate'
import { fetchFiles } from './github'
import { runCommand } from './run-command'
import {
  FIRST,
  installedVersions,
  ORIGIN,
  type Origin,
  readChosenVersion,
  versionFolder,
  writeJson,
} from './versions'

/** Where an update works: the data folder, the folder of the version first installed, and the
 * version running now. */
export interface Place {
  data: string
  first: string
  running: string
}

/** Fetches, builds and checks a version, saying each step to `onStep`. One that is on this computer
 * already is only checked. */
export async function makeVersion(
  place: Place,
  wanted: Origin,
  onStep: (step: string) => void,
): Promise<void> {
  const folder = versionFolder(place.first, wanted.commit)
  await requireApart(place)
  await mkdir(dirname(folder), { recursive: true })
  if (!(await isThere(folder))) {
    await removeOldVersions(place)
    await makeFolder(place, wanted, folder, onStep)
    return
  }
  onStep('Checking that it starts')
  await checkVersion(folder, place.data)
  await writeJson(join(folder, ORIGIN), wanted)
}

/** An update writes only in Egret's own folder. One kept inside the data folder would have it write
 * there. */
export async function requireApart({ data, first }: Place): Promise<void> {
  const within = relative(await realpath(data).catch(() => data), await realpath(first))
  if (!within.startsWith('..') && !isAbsolute(within)) {
    throw new Error(
      "Egret's own folder is inside the data folder, which an update never changes; move it out",
    )
  }
}

/** Whether a version starts and can read the data folder, as that version itself says. It is asked
 * before it is used. */
export async function checkVersion(folder: string, data: string): Promise<void> {
  const program = join(folder, 'dist', 'program.mjs')
  const check = runCommand(process.execPath, [program, 'check', '--data', data], folder, 2)
  await check.catch(failsBecause('This version cannot be used here.'))
}

const failsBecause = (what: string) => (error: Error) => {
  throw new Error(`${what}\n${error.message}`)
}

const isThere = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

/** Versions that are neither running nor chosen nor the one before that. */
async function removeOldVersions({ first, running }: Place): Promise<void> {
  const { current, previous } = await readChosenVersion(first)
  const stay = [FIRST, current, previous, running]
  for (const id of await installedVersions(first)) {
    if (!stay.includes(id)) await rm(versionFolder(first, id), { recursive: true, force: true })
  }
}

/** The version is made under another name, and gets its own only when it is whole. */
async function makeFolder(
  { data }: Place,
  wanted: Origin,
  folder: string,
  onStep: (step: string) => void,
): Promise<void> {
  const fresh = `${folder}.new`
  // An update cut short may have left it behind.
  await rm(fresh, { recursive: true, force: true })
  try {
    onStep('Downloading it from GitHub')
    await downloadVersion(wanted, fresh)
    onStep('Installing the packages it is made with')
    const install = ['ci', '--include=dev', '--engine-strict', '--no-audit', '--no-fund']
    await runCommand('npm', install, fresh, 15).catch(
      failsBecause('The packages of this version could not be installed.'),
    )
    onStep('Building it')
    await runCommand('npm', ['run', 'build'], fresh, 5).catch(
      failsBecause('This version could not be built.'),
    )
    onStep('Checking that it starts')
    await checkVersion(fresh, data)
    await writeJson(join(fresh, ORIGIN), wanted)
    await rename(fresh, folder)
  } catch (error) {
    await rm(fresh, { recursive: true, force: true })
    throw error
  }
}

async function downloadVersion({ copy, branch, commit }: Origin, folder: string): Promise<void> {
  const files = Object.entries(unzipSync(await fetchFiles(copy, commit)))
    // GitHub puts everything in one folder named for the commit.
    .map(([name, bytes]) => [name.slice(name.indexOf('/') + 1), bytes] as const)
    .filter(([name]) => name && !name.endsWith('/'))
  for (const [name] of files) {
    if (isAbsolute(name) || normalize(name).startsWith('..') || name.includes('\\')) {
      throw new Error(`the download names a file outside its folder: ${name}`)
    }
  }
  const [, about] = files.find(([name]) => name === 'package.json') ?? []
  if (!about || packageName(about) !== 'egret') {
    throw new Error(`${branch} of ${copy} does not hold Egret`)
  }
  for (const [name, bytes] of files) {
    await mkdir(dirname(join(folder, name)), { recursive: true })
    await writeFile(join(folder, name), bytes)
  }
}

const packageName = (json: Uint8Array): unknown =>
  (JSON.parse(Buffer.from(json).toString('utf8')) as { name?: unknown }).name
