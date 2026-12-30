import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { Updater } from '../../src/update/updater'
import { FIRST } from '../../src/update/versions'
import { commitOf, COPY, standInForGitHub } from '../support/github'
import { aboutPackage, codeOf, egretToUpdate, isThere, programNamed } from '../support/versions'

const COMMIT = commitOf('a')
const CODE = codeOf(programNamed('next'))

/** Asks for a version whose code is `files`, and sees that it is refused for the reason given and
 * that nothing of it stays. */
async function assertRefused(
  t: TestContext,
  files: Record<string, string>,
  why: RegExp,
): Promise<void> {
  standInForGitHub(t, { main: { commit: COMMIT, files } })
  const { first, updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  await assert.rejects(updates.prepare(COPY, 'main', COMMIT), why)
  const { others, step } = await updates.state()
  assert.deepEqual(others, [])
  assert.equal(step, null)
  // The folder a version is made in, until it is whole.
  assert.equal(await isThere(join(first, '.versions', `${COMMIT}.new`)), false)
}

test('a branch that holds some other program is refused', async t => {
  await assertRefused(t, { 'package.json': '{"name":"something-else"}' }, /does not hold Egret/)
})

test('a version without its list of packages is refused', async t => {
  const { 'package-lock.json': _list, ...files } = CODE
  await assertRefused(t, files, /packages of this version could not be installed\./)
})

test('a version made for a later Node.js is refused', async t => {
  const about = JSON.stringify({ ...aboutPackage, engines: { node: '>=99' } })
  const files = { ...CODE, 'package.json': about }
  await assertRefused(t, files, /could not be installed\.\n[^]*EBADENGINE/)
})

test('a version that cannot be built is refused with what its build printed', async t => {
  const files = { ...CODE, 'build.mjs': "throw new Error('the build broke')" }
  await assertRefused(t, files, /could not be built\.\n[^]*the build broke/)
})

test('a version that cannot use the data folder is refused with its own words', async t => {
  const program = programNamed(
    'next',
    `if (command === 'check') {
      console.error('egret: a later Egret has used the data folder')
      process.exit(1)
    }`,
  )
  const why = /cannot be used here\.\negret: a later Egret has used the data folder/
  await assertRefused(t, codeOf(program), why)
})

test('a download that names a file outside its own folder is refused', async t => {
  await assertRefused(t, { ...CODE, '../../outside.txt': 'x' }, /outside its folder/)
})

test('a version is refused when its branch or the copy has changed since it was shown', async t => {
  standInForGitHub(t, { main: { commit: COMMIT, files: CODE } })
  const { updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  await assert.rejects(updates.prepare(COPY, 'main', commitOf('9')), /has changed on GitHub/)
  await assert.rejects(updates.prepare('else/egret', 'main', COMMIT), /was changed since/)
  await assert.rejects(updates.prepare(COPY, 'gone', COMMIT), /is not there, or is private/)
})

test('a version that was not fetched cannot be used', async () => {
  const { updates } = await egretToUpdate()
  await assert.rejects(updates.usable(COMMIT), /not on this computer/)
})

test('an Egret kept inside the data folder is not updated, since that would write there', async t => {
  standInForGitHub(t, { main: { commit: COMMIT, files: CODE } })
  const { first, updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  const inside = new Updater({ data: dirname(first), first, running: FIRST })
  await assert.rejects(inside.prepare(COPY, 'main', COMMIT), /inside the data folder/)
})
