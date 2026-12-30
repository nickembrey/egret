/** What `npm start` and the command line run: the starter, which starts the version of Egret in
 * use. */
import { fileURLToPath } from 'node:url'
import { start } from './update/starter'

start(fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, ''), process.argv.slice(2)).then(
  code => {
    process.exitCode = code
  },
  error => {
    console.error(`egret: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  },
)
