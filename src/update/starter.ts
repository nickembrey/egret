/** The starter: runs the version of Egret in use, and puts another in its place when asked. The one
 * first installed is never replaced, so all it needs is in this file and `versions.ts`, and what it
 * asks of a version can never change. */
import { type ChildProcess, spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { FIRST, readChosenVersion, saveChosenVersion, versionFolder } from './versions'

/** What a version says to the starter: that its page is open, that another version is to take its
 * place, or why it stopped. */
export interface ToStarter {
  open?: number
  switch?: string
  failed?: string
}

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const

/** What a signal sent to the starter acts on: the version running now. */
interface Running {
  child: ChildProcess | null
  stopped: boolean
}

/** Runs Egret until it ends, and gives the code to end with. `patience` is how long a version that
 * takes another's place has to open, in milliseconds. */
export async function start(first: string, args: string[], patience = 60_000): Promise<number> {
  if (args[0] === 'back') return goBack(first, args)
  const running: Running = { child: null, stopped: false }
  const stop = (signal: NodeJS.Signals) => {
    running.stopped = true
    running.child?.kill(signal)
  }
  for (const signal of SIGNALS) process.on(signal, stop)
  try {
    return await runVersions(first, args, patience, running)
  } finally {
    for (const signal of SIGNALS) process.off(signal, stop)
  }
}

const programOf = (first: string, id: string) =>
  join(versionFolder(first, id), 'dist', 'program.mjs')

const isInstalled = (first: string, id: string) =>
  access(programOf(first, id)).then(
    () => true,
    () => false,
  )

/** The `back` command: chooses the version that ran before. The starter does it itself, so that it
 * works whatever version is chosen. */
async function goBack(first: string, args: string[]): Promise<number> {
  const { current, previous } = await readChosenVersion(first)
  const before = previous ?? FIRST
  if (args.length > 1) throw new Error('usage: node dist/egret.mjs back')
  if (before === current) throw new Error('there is no version before this one')
  if (!(await isInstalled(first, before))) {
    throw new Error('the version before this one is no longer on this computer')
  }
  await saveChosenVersion(first, { current: before, previous: current })
  console.log('Egret is back at the version before. If it is open, stop it and start it again.')
  return 0
}

/** Runs the chosen version, and each that is to take the place of the one before it. When one of
 * those does not open, the version that ran before it runs again. */
async function runVersions(
  first: string,
  args: string[],
  patience: number,
  running: Running,
): Promise<number> {
  let current = await versionToRun(first)
  let id = current
  let port: number | null = null
  let trouble = ''
  for (;;) {
    const trying = id !== current
    // Only a version that has opened is the chosen one from now on.
    const choose = () => {
      const chosen = { current: id, previous: current }
      current = id
      return saveChosenVersion(first, chosen).catch((error: Error) =>
        console.error(`egret: this version is not kept as the chosen one: ${error.message}`),
      )
    }
    // A version taking another's place opens at the address the page is on.
    const ended = await runOnce(running, {
      program: programOf(first, id),
      args: port === null ? args : [...args, '--port', String(port)],
      env: { EGRET_FIRST: first, EGRET_VERSION: id, EGRET_TROUBLE: trouble },
      ...(trying ? { patience, onOpen: choose } : {}),
    })
    if (running.stopped) return ended.code
    port = ended.port ?? port
    if (ended.port !== null && ended.next) {
      trouble = ''
      id = ended.next
    } else if (trying && ended.port === null) {
      trouble = `The other version was not started: ${ended.why}. The version that ran before is running again.`
      id = current
    } else {
      return ended.code
    }
  }
}

async function versionToRun(first: string): Promise<string> {
  const { current } = await readChosenVersion(first)
  if (await isInstalled(first, current)) return current
  console.error(
    'egret: the version chosen last is no longer on this computer; this is the version first installed',
  )
  return FIRST
}

/** How a version ended: with what code, at what port it had opened, which version it said is to
 * take its place, and why it stopped, for one that never opened. */
interface Ended {
  code: number
  port: number | null
  next: string | null
  why: string
}

/** Runs one version to its end. With `patience`, one that has not opened by then is stopped. */
async function runOnce(
  running: Running,
  version: {
    program: string
    args: string[]
    env: Record<string, string>
    patience?: number
    onOpen?: () => Promise<void>
  },
): Promise<Ended> {
  const child = spawn(process.execPath, [version.program, ...version.args], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, ...version.env },
  })
  running.child = child
  const said: Omit<Ended, 'code'> = { port: null, next: null, why: 'it did not open' }
  let opening: Promise<void> | undefined
  const giveUp = () => {
    said.why = 'it did not open in time'
    child.kill('SIGKILL')
  }
  const waiting = version.patience === undefined ? undefined : setTimeout(giveUp, version.patience)
  child.on('message', (told: ToStarter) => {
    if (told.failed) said.why = told.failed
    if (told.switch) said.next = told.switch
    if (told.open === undefined) return
    clearTimeout(waiting)
    said.port = told.open
    opening = version.onOpen?.()
  })
  const code = await exitCodeOf(child)
  clearTimeout(waiting)
  await opening
  return { code, ...said }
}

const exitCodeOf = (child: ChildProcess) =>
  new Promise<number>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 1)))
  })
