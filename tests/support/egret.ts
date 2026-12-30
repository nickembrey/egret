/** Egret as it is started from a command line. */
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
let isBuilt = false

interface Ended {
  status: number | null
  stdout: string
  stderr: string
}

/** Runs one of Egret's commands on a data folder, to its end. */
export function runEgret(data: string, ...command: string[]): Ended {
  if (!isBuilt) execFileSync(process.execPath, ['build.mjs'], { cwd: root, stdio: 'ignore' })
  isBuilt = true
  const program = join(root, 'dist', 'egret.mjs')
  return spawnSync(process.execPath, [program, ...command, '--data', data], { encoding: 'utf8' })
}

/** Prints the sample with the `print` command, and returns the printing's code. */
export function printByCommand(data: string, copies: number): string {
  const { stdout } = runEgret(data, 'print', 'sample-quiz', '--copies', String(copies))
  return /Printing ([A-Z2-9]{4}):/.exec(stdout)![1]!
}
