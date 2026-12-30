/** Bundles the tests into the folder `dist-test`, and runs them. Words given to it choose which:
 * `npm test -- grades` runs the test files with "grades" in their path. */
import { spawnSync } from 'node:child_process'
import { readdirSync, rmSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleInto } from '../bundle.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const words = process.argv.slice(2)
const chosen = readdirSync(join(root, 'tests'), { recursive: true })
  .map(name => name.split(sep).join('/'))
  .filter(name => name.endsWith('.test.ts'))
  .filter(name => !words.length || words.some(word => name.includes(word)))
if (!chosen.length) throw new Error(`no test file has ${words.join(' or ')} in its path`)

const bundles = Object.fromEntries(
  chosen.map(name => [name.replaceAll('/', '-').replace(/\.ts$/, ''), `tests/${name}`]),
)
// The starter is tested as a program of its own, so it is built beside the tests.
const folder = await bundleInto('dist-test', { start: 'src/update/starter.ts', ...bundles })
// The tests run are exactly the ones just built, never an older bundle left in the folder.
runNode('--test', ...Object.keys(bundles).map(name => join(folder, `${name}.mjs`)))
if (!words.length) buildExample()

/** The example is only built, to see that it can be. */
function buildExample() {
  const site = join(folder, 'example')
  rmSync(site, { recursive: true, force: true })
  runNode(join(root, 'example', 'build.mjs'), site)
}

function runNode(...given) {
  const { status } = spawnSync(process.execPath, given, { cwd: root, stdio: 'inherit' })
  if (status !== 0) process.exit(status ?? 1)
}
