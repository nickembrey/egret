import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { FIRST, readChosenVersion, saveChosenVersion } from '../../src/update/versions'
import { commitOf } from '../support/github'
import { installedEgret, programNamed, putFiles } from '../support/versions'

// The starter runs the chosen version of Egret and puts another in its place when that is asked
// for. It is tested as it runs on an instructor's computer: as a program of its own.

const SECOND = commitOf('a')
const BROKEN = commitOf('b')
const SILENT = commitOf('c')
const PROGRAMS = {
  [SECOND]: programNamed('second'),
  [BROKEN]: programNamed(
    'broken',
    `if (command === 'serve') {
      process.send({ failed: 'it broke' }, () => process.exit(1))
      await new Promise(() => setTimeout(() => {}, 5000))
    }`,
  ),
  [SILENT]: programNamed(
    'silent',
    "if (command === 'serve') await new Promise(() => setTimeout(() => {}, 60000))",
  ),
}

/** The folder of an Egret with those three versions beside the one first installed. */
async function egretWithVersions(): Promise<string> {
  const first = await installedEgret()
  for (const [id, program] of Object.entries(PROGRAMS)) {
    await putFiles(join(first, '.versions', id), { 'dist/program.mjs': program })
  }
  return first
}

/** The same, with the second version chosen after the first. */
async function egretOnSecond(): Promise<string> {
  const first = await egretWithVersions()
  await saveChosenVersion(first, { current: SECOND, previous: FIRST })
  return first
}

/** Runs the starter of the Egret in this folder, until the test ends at the latest. `patience` is
 * how many milliseconds a version has to open. `ended` gives the code the starter ends with, and
 * `printed` what it has printed so far. */
async function runStarter(t: TestContext, first: string, command: string[], patience = 30_000) {
  // The starter is built beside the tests.
  const starter = new URL('./start.mjs', import.meta.url).href
  const script = join(first, 'run.mjs')
  await writeFile(
    script,
    `import { start } from ${JSON.stringify(starter)}
process.exitCode = await start(${JSON.stringify(first)}, process.argv.slice(2), ${patience})
`,
  )
  const child = spawn(process.execPath, [script, ...command], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  // A version ends by itself when its starter is gone.
  t.after(() => child.kill('SIGKILL'))
  const ended = new Promise<number | null>(resolve => child.once('close', resolve))
  let output = ''
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    output += text
  })
  const stop = () => {
    child.kill('SIGTERM')
    return ended
  }
  return { ended, printed: () => output, stop }
}

/** Looks again and again until there is something to see, for twenty seconds at most. */
async function waitFor<T>(what: string, look: () => T | null | Promise<T | null>): Promise<T> {
  const end = Date.now() + 20_000
  while (Date.now() < end) {
    const seen = await look()
    if (seen !== null) return seen
    await pause(5)
  }
  throw new Error(`${what} did not come`)
}

interface Page {
  name: string
  trouble: string
}

/** Opens Egret's page until the test ends. `pageOf` waits for the page of one version, always at
 * the address of the first one opened. `changeTo` asks for another version. */
async function openEgret(t: TestContext, first: string, patience?: number) {
  const { printed, stop } = await runStarter(t, first, ['serve', '--port', '0'], patience)
  const port = await waitFor('an open page', () => /open (\d+)/.exec(printed())?.[1] ?? null)
  const address = `http://127.0.0.1:${port}/`
  const pageNow = () =>
    fetch(address)
      .then(answer => answer.json() as Promise<Page>)
      .catch(() => null)
  const pageOf = (name: string) =>
    waitFor(`the page of ${name}`, async () => {
      const page = await pageNow()
      return page?.name === name ? page : null
    })
  const changeTo = async (id: string) => {
    await fetch(`${address}?to=${id}`)
    // The page that was asked closes first, so what is seen after this is a version started since.
    await waitFor('the end of the page', async () => ((await pageNow()) ? null : true))
  }
  return { address, changeTo, pageOf, stop }
}

test('another version opens at the same address, and is the chosen one from then on', async t => {
  const first = await egretWithVersions()
  const { changeTo, pageOf } = await openEgret(t, first)
  await pageOf('first')
  await changeTo(SECOND)
  assert.equal((await pageOf('second')).trouble, '')
  assert.deepEqual(await readChosenVersion(first), { current: SECOND, previous: FIRST })
})

test('when another version breaks as it starts, the one before is back and says why', async t => {
  const first = await egretWithVersions()
  const { changeTo, pageOf } = await openEgret(t, first)
  await changeTo(SECOND)
  await pageOf('second')
  await changeTo(BROKEN)
  const { trouble } = await pageOf('second')
  assert.match(trouble, /not started: it broke\. The version that ran before/)
  assert.deepEqual(await readChosenVersion(first), { current: SECOND, previous: FIRST })
})

test('what went wrong with one version is not told of the next that opens', async t => {
  const { changeTo, pageOf } = await openEgret(t, await egretOnSecond())
  await changeTo(BROKEN)
  assert.notEqual((await pageOf('second')).trouble, '')
  await changeTo(FIRST)
  assert.equal((await pageOf('first')).trouble, '')
})

test('when another version does not open in time, the one before is back and says why', async t => {
  const first = await egretOnSecond()
  const { changeTo, pageOf } = await openEgret(t, first, 1500)
  await changeTo(SILENT)
  assert.match((await pageOf('second')).trouble, /did not open in time/)
  assert.deepEqual(await readChosenVersion(first), { current: SECOND, previous: FIRST })
})

test('a starter stopped from outside leaves nothing running', { timeout: 30_000 }, async t => {
  const { address, changeTo, pageOf, stop } = await openEgret(t, await egretWithVersions())
  await changeTo(SECOND)
  await pageOf('second')
  await stop()
  await assert.rejects(fetch(address))
})

test('the back command chooses the version before, and then the later one again', async t => {
  const first = await egretOnSecond()
  assert.equal(await (await runStarter(t, first, ['back'])).ended, 0)
  assert.deepEqual(await readChosenVersion(first), { current: FIRST, previous: SECOND })
  assert.equal(await (await runStarter(t, first, ['back'])).ended, 0)
  assert.deepEqual(await readChosenVersion(first), { current: SECOND, previous: FIRST })
})
