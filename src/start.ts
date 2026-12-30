/** What `node dist/egret.mjs` starts: the chosen version of Egret, as a program of its own under
 * this one, with the same arguments. When that version asks for another, this starts the other in
 * its place, and the one before again if the other does not open. The starter that runs is always
 * the one first installed, whatever version it starts. So every later version has to answer to it
 * as this one does: a program at dist/program.mjs, what `Told` says, and the command `check`, which
 * an update asks before use. */
import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { choose, chosen, FIRST, folderOf } from './versions'

/** What a version says to the starter: that its page is open, that another version is to take its
 * place, or why it stopped. */
export interface Told {
  open?: number
  switch?: string
  failed?: string
}
const program = (first: string, id: string) => join(folderOf(first, id), 'dist', 'program.mjs')

/** Runs Egret until it ends, and gives the code to end with. */
export async function start(first: string, args: string[], patience = 60_000): Promise<number> {
  const there = (id: string) =>
    access(program(first, id)).then(
      () => true,
      () => false,
    )
  let { current, previous } = await chosen(first)
  if (args[0] === 'back') {
    const before = previous ?? FIRST
    if (args.length > 1) throw new Error('usage: node dist/egret.mjs back')
    if (before === current) throw new Error('there is no version before this one')
    if (!(await there(before))) {
      throw new Error('the version before this one is no longer on this computer')
    }
    await choose(first, { current: before, previous: current })
    console.log('Egret is back at the version before. If it is open, stop it and start it again.')
    return 0
  }
  if (!(await there(current))) {
    console.error(
      'egret: the version chosen last is no longer on this computer; this is the version first installed',
    )
    current = FIRST
  }
  let running = current
  let port: number | null = null
  let trouble = ''
  let stopped = false
  let child: ReturnType<typeof spawn> | null = null
  const stop = (signal: NodeJS.Signals) => {
    stopped = true
    child?.kill(signal)
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
  for (const signal of signals) process.on(signal, stop)
  try {
    for (;;) {
      let opened = false
      let next: string | null = null
      let why = 'it did not open'
      // A version taking another's place opens at the address the page is on.
      child = spawn(
        process.execPath,
        [program(first, running), ...args, ...(port === null ? [] : ['--port', String(port)])],
        {
          stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
          env: {
            ...process.env,
            EGRET_FIRST: first,
            EGRET_VERSION: running,
            EGRET_TROUBLE: trouble,
          },
        },
      )
      const on = child
      const trying = running !== current
      const late = trying
        ? setTimeout(() => {
            why = 'it did not open in time'
            on.kill('SIGKILL')
          }, patience)
        : undefined
      let written: Promise<unknown> = Promise.resolve()
      on.on('message', (told: Told) => {
        if (told.failed) why = told.failed
        if (told.switch) next = told.switch
        if (told.open === undefined) return
        clearTimeout(late)
        opened = true
        port = told.open
        // Only a version that has opened is the chosen one from now on.
        if (trying) {
          ;[current, previous] = [running, current]
          written = choose(first, { current, previous }).catch(error =>
            console.error(`egret: this version is not kept as the chosen one: ${error.message}`),
          )
        }
      })
      const code = await new Promise<number>((resolve, reject) => {
        on.once('error', reject)
        on.once('close', (ended, signal) => resolve(ended ?? (signal === 'SIGINT' ? 130 : 1)))
      })
      clearTimeout(late)
      await written
      if (stopped) return code
      if (opened && next) {
        trouble = ''
        running = next
      } else if (trying && !opened) {
        trouble = `The other version was not started: ${why}. The version that ran before is running again.`
        running = current
      } else {
        return code
      }
    }
  } finally {
    for (const signal of signals) process.off(signal, stop)
  }
}
