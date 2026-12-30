import assert from 'node:assert/strict'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { Updating } from '../../src/web/asked'
import { serve } from '../../src/web/server'
import { sampleData } from '../support/data'
import { commitOf, COPY, standInForGitHub } from '../support/github'
import { egretToUpdate, isThere } from '../support/versions'

/** Egret's page open on a data folder until the test ends, and `ask`: the status it answers a
 * question about updates with. A question with something to send is a POST, any other a GET. */
async function openPage(t: TestContext, data: string, updating?: Updating) {
  const { server, link } = await serve(data, 0, undefined, updating)
  t.after(() => server.close())
  const { run } = (await (await fetch(`${link}api/run`)).json()) as { run: string }
  // The page names its run of Egret in this header with everything it asks.
  const ask = async (
    path: string,
    sent?: object,
    headers: Record<string, string> = { 'x-egret': run },
  ) => {
    const post = { method: 'POST', body: JSON.stringify(sent) }
    const answer = await fetch(`${link}api/update${path}`, { headers, ...(sent ? post : {}) })
    return answer.status
  }
  return { ask }
}

/** The same for an Egret that can be updated, with the versions it was told to change to in `left`
 * and what was asked of GitHub in `asked`. */
async function openPageWithUpdates(t: TestContext) {
  const asked = standInForGitHub(t, {})
  const { data, first, updates } = await egretToUpdate()
  const left: string[] = []
  const { ask } = await openPage(t, data, { updater: updates, leave: id => left.push(id) })
  return { ask, asked, first, left }
}

test('an update is refused to any page but the one of this run, and nothing is written', async t => {
  const { ask, first } = await openPageWithUpdates(t)
  assert.equal(await ask('/copy', { copy: COPY }, {}), 403)
  assert.equal(await ask('/copy', { copy: COPY }, { 'x-egret': 'another run' }), 409)
  assert.equal(await ask('', undefined, {}), 409)
  assert.equal(await isThere(join(first, '.versions')), false)
})

test('the page of this run is told the versions and can choose the copy', async t => {
  const { ask, asked } = await openPageWithUpdates(t)
  assert.equal(await ask(''), 200)
  assert.equal(await ask('/copy', { copy: COPY, more: 'x' }), 400)
  assert.equal(await ask('/copy', { copy: COPY }), 200)
  assert.deepEqual(asked, [])
})

test('GitHub is not asked for branches by a GET, which opening a link would send', async t => {
  const { ask, asked } = await openPageWithUpdates(t)
  assert.equal(await ask('/branches'), 404)
  assert.deepEqual(asked, [])
})

test('a version that is not on this computer is not changed to', async t => {
  const { ask, asked, left } = await openPageWithUpdates(t)
  assert.equal(await ask('/switch', { to: commitOf('a') }), 400)
  assert.deepEqual(left, [])
  assert.deepEqual(asked, [])
})

test('an Egret that offers no updates has none of these addresses', async t => {
  const { ask } = await openPage(t, await sampleData())
  assert.equal(await ask(''), 404)
})
