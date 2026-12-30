/** Runs npm and Node for an update. */
import { spawn } from 'node:child_process'
import { delimiter, dirname } from 'node:path'

/** Runs a command to its end and fails with the end of what it printed. */
export function runCommand(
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
