import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { FIRST, readChosenVersion } from '../../src/update/versions'
import { commitOf, COPY, standInForGitHub } from '../support/github'
import { codeOf, egretToUpdate, programNamed } from '../support/versions'

// A version is a commit of a branch, in a copy of Egret's code on GitHub.
const NEXT = commitOf('a')
const BRANCHES = { 'a/b': { commit: NEXT, files: codeOf(programNamed('next')) } }

test('GitHub is asked for nothing before the instructor has said which copy and then asks', async t => {
  const asked = standInForGitHub(t, BRANCHES)
  const { updates } = await egretToUpdate()
  await assert.rejects(updates.branches(), /which copy on GitHub/)
  assert.equal(await updates.useCopy(`https://github.com/${COPY}`), COPY)
  assert.equal((await updates.state()).copy, COPY)
  assert.deepEqual(asked, [])
})

test('the branches of the copy are listed, and the newest commit of one is described', async t => {
  standInForGitHub(t, BRANCHES)
  const { updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  assert.deepEqual(await updates.branches(), [{ name: 'a/b', commit: NEXT }])
  assert.deepEqual(await updates.newest('a/b'), {
    commit: NEXT,
    title: 'A change',
    committed: '2026-12-28T10:00:00Z',
  })
})

test('a version is built beside the running one, and is not used until that is asked for', async t => {
  standInForGitHub(t, BRANCHES)
  const { first, updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  await updates.prepare(COPY, 'a/b', NEXT)
  const { others, running, step } = await updates.state()
  assert.equal(running.id, FIRST)
  assert.equal(step, null)
  assert.deepEqual(others, [
    {
      id: NEXT,
      copy: COPY,
      branch: 'a/b',
      commit: NEXT,
      title: 'A change',
      committed: '2026-12-28T10:00:00Z',
    },
  ])
  await updates.usable(NEXT)
  assert.deepEqual(await readChosenVersion(first), { current: FIRST, previous: null })
})

test('a version that is here already is not fetched again', async t => {
  const asked = standInForGitHub(t, BRANCHES)
  const { updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  await updates.prepare(COPY, 'a/b', NEXT)
  await updates.prepare(COPY, 'a/b', NEXT)
  assert.equal(asked.filter(path => path.includes('zipball')).length, 1)
})

test('an update leaves the data folder as it was', async t => {
  standInForGitHub(t, BRANCHES)
  const { data, updates } = await egretToUpdate()
  const before = await contentOf(data)
  await updates.useCopy(COPY)
  await updates.branches()
  await updates.prepare(COPY, 'a/b', NEXT)
  await updates.usable(NEXT)
  await updates.prepare(COPY, 'a/b', NEXT)
  assert.deepEqual(await contentOf(data), before)
})

/** Every file in a folder and the folders in it, by path, with its content. */
async function contentOf(folder: string): Promise<Record<string, string>> {
  const content: Record<string, string> = {}
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    if (entry.isFile()) content[path] = await readFile(path, 'base64')
  }
  return content
}

const TWO_BRANCHES = {
  one: { commit: commitOf('a'), files: codeOf(programNamed('one')) },
  two: { commit: commitOf('b'), files: codeOf(programNamed('two')) },
}

test('while one version is being fetched, another is refused', async t => {
  standInForGitHub(t, TWO_BRANCHES)
  const { updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  const fetching = updates.prepare(COPY, 'one', commitOf('a'))
  await assert.rejects(updates.prepare(COPY, 'two', commitOf('b')), /being fetched already/)
  await fetching
})

test('a version that was never used is cleared away when another is fetched', async t => {
  standInForGitHub(t, TWO_BRANCHES)
  const { updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  await updates.prepare(COPY, 'one', commitOf('a'))
  await updates.prepare(COPY, 'two', commitOf('b'))
  const { others } = await updates.state()
  assert.deepEqual(
    others.map(version => version.branch),
    ['two'],
  )
})
