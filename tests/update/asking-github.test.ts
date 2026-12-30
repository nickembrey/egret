import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { parseCopyName } from '../../src/update/github'
import { COPY } from '../support/github'
import { egretToUpdate } from '../support/versions'

/** Asks for the branches of a copy, with `answer` in place of GitHub's. */
async function branchesWhen(t: TestContext, answer: () => Promise<Response>) {
  const { updates } = await egretToUpdate()
  await updates.useCopy(COPY)
  t.mock.method(globalThis, 'fetch', answer)
  return updates.branches()
}

test('GitHub out of reach is said, with the reason', async t => {
  const cause = new Error('getaddrinfo ENOTFOUND api.github.com')
  const asking = branchesWhen(t, async () => {
    throw new TypeError('fetch failed', { cause })
  })
  await assert.rejects(asking, /GitHub could not be reached: getaddrinfo/)
})

test('when GitHub takes no more questions, the instructor hears when to try again', async t => {
  const headers = { 'x-ratelimit-remaining': '0' }
  const asking = branchesWhen(t, async () => new Response('{}', { status: 403, headers }))
  await assert.rejects(asking, /try again in an hour/)
})

test('an error on the side of GitHub is said with its number', async t => {
  const asking = branchesWhen(t, async () => new Response('{}', { status: 500 }))
  await assert.rejects(asking, /an error \(500\)/)
})

test('an answer that is no list of branches is not taken for one', async t => {
  const asking = branchesWhen(t, async () => new Response('{"message":"?"}'))
  await assert.rejects(asking, /does not understand/)
})

test('a copy is named by its owner and name, or by its address on GitHub', () => {
  for (const said of [
    'a/b',
    ' a/b ',
    'https://github.com/a/b',
    'https://github.com/a/b.git',
    'https://github.com/a/b/',
  ]) {
    assert.equal(parseCopyName(said), 'a/b', said)
  }
})

test('a copy is named by nothing else', () => {
  for (const said of [
    '',
    'a',
    'a/..',
    'a/.',
    'a/b/c',
    '../b',
    'https://example.com/a/b',
    'http://github.com/a/b',
    'a/b?x',
    'a/b#x',
    '-a/b',
    'a b/c',
  ]) {
    assert.throws(() => parseCopyName(said), /owner\/name/, said)
  }
})
