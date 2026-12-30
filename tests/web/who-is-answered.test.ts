import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { hostsOn } from '../../src/web/server'
import { openEgret, type OpenEgret } from '../support/server'

const ONE_PAPER = JSON.stringify({ quiz: 'sample-quiz', copies: 1 })

test('the page is given to this computer, and no other computer can reach it', async t => {
  const { address, server } = await openEgret(t)
  const page = await fetch(address)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.match(await page.text(), /<title>Egret<\/title>/)
  const listening = server.address() as AddressInfo
  assert.equal(listening.address, '127.0.0.1')
  assert.equal(address, `http://${hostsOn(listening.port)[0]}/`)
})

test('the page is reached at its port, or on port 80 without one, as a browser writes it', () => {
  assert.deepEqual(hostsOn(4725), ['127.0.0.1:4725', 'localhost:4725'])
  assert.deepEqual(hostsOn(80), ['127.0.0.1', 'localhost'])
})

test("nothing is done without the header that only Egret's own page can send", async t => {
  // Another site's page, open in the same browser, can send a request here but not that header.
  const { address, data } = await openEgret(t)
  const print = await fetch(`${address}api/print`, { method: 'POST', body: ONE_PAPER })
  assert.equal(print.status, 403)
  const scan = await fetch(`${address}api/scans?name=x.pdf`, { method: 'POST', body: 'x' })
  assert.equal(scan.status, 403)
  assert.deepEqual(await readdir(data), ['quizzes'])
})

// A page left open from an earlier run of Egret may show another folder than the one Egret has now,
// so it can neither change nor read this one. A second server stands for the later run.

test('a page opened on an earlier run is told so, whatever it asks for', async t => {
  const { run: earlierRun } = await openEgret(t)
  const { address } = await openEgret(t)
  const headers = { 'x-egret': earlierRun }
  for (const [path, asked] of [
    ['api/print', { method: 'POST', headers, body: ONE_PAPER }],
    ['api/scans?name=x.pdf', { method: 'POST', headers, body: 'x' }],
    ['api/course', { headers }],
  ] as const) {
    const answer = await fetch(`${address}${path}`, asked)
    assert.equal(answer.status, 409, path)
    const { error } = (await answer.json()) as { error: string }
    assert.match(error, /started again since this page was opened/, path)
  }
})

test('a link that names an earlier run, or none, is refused', async t => {
  const { run: earlierRun } = await openEgret(t)
  const { address } = await openEgret(t)
  for (const path of [
    `files/printings/ABCD/papers.pdf?run=${earlierRun}`,
    `api/printings/ABCD/grades.csv?run=${earlierRun}`,
    'api/printings/ABCD/grades.csv',
    'api/course',
  ]) {
    assert.equal((await fetch(`${address}${path}`)).status, 409, path)
  }
})

test('each run has its own name, which is told to whoever asks', async t => {
  const earlier = await openEgret(t)
  const later = await openEgret(t)
  // Asked with no header, as a page just opened asks.
  const answer = await fetch(`${later.address}api/run`)
  assert.deepEqual(await answer.json(), { run: later.run })
  assert.notEqual(later.run, earlier.run)
})

test('a request that reaches this computer under another name is refused', async t => {
  // A site can point its own name at this computer, and its page would then be let in as Egret's.
  const egret = await openEgret(t)
  const { port } = egret.server.address() as AddressInfo
  for (const host of [
    'example.com',
    `example.com:${port}`,
    `localhost.example.com:${port}`,
    `127.0.0.1.example.com:${port}`,
    'localhost',
    '127.0.0.1',
  ]) {
    assert.equal(await statusUnder(host, egret), 403, host)
  }
  assert.equal(await statusUnder('example.com', egret, 'POST'), 403)
  assert.equal(await statusUnder(`localhost:${port}`, egret), 200)
  assert.equal(await statusUnder(`127.0.0.1:${port}`, egret), 200)
})

/** The status of what is answered to the page's own request when it names `host` as the place it
 * goes to. `fetch` lets nobody choose that. */
function statusUnder(host: string, { address, run }: OpenEgret, method = 'GET'): Promise<number> {
  const headers = { host, 'x-egret': run }
  return new Promise((resolve, reject) => {
    const asked = request(`${address}api/course`, { method, headers }, answer => {
      answer.resume()
      resolve(answer.statusCode!)
    })
    asked.on('error', reject).end()
  })
}
