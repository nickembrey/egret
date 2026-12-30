import assert from 'node:assert/strict'
import test from 'node:test'
import { print } from '../support/printings'
import { openEgret } from '../support/server'

test("the page's script and the font of its papers are given without the page's header", async t => {
  // A browser asks for the parts of a page without it, and these tell nothing of the course.
  const { address } = await openEgret(t)
  const script = await fetch(`${address}page.js`)
  assert.equal(script.status, 200)
  assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8')
  assert.match(await script.text(), /Version and updates/)
  const font = await fetch(`${address}packages/dejavu-fonts-ttf/ttf/DejaVuSans.ttf`)
  assert.equal(font.status, 200)
  assert.equal(font.headers.get('content-type'), 'font/ttf')
})

test("nothing else of the fonts' package is given, not even a font that no paper uses", async t => {
  const { address } = await openEgret(t)
  for (const path of [
    'packages/dejavu-fonts-ttf/ttf/DejaVuSerif.ttf',
    'packages/dejavu-fonts-ttf/ttf/..%2f..%2fpackage.json',
    'packages/dejavu-fonts-ttf/package.json',
  ]) {
    const { status } = await fetch(`${address}${path}`)
    assert.ok(status >= 400, `${path}: ${status}`)
  }
})

test('every answer, a refusal too, tells the browser to keep it from other sites', async t => {
  const { address, link } = await openEgret(t)
  const answers = [
    await fetch(address),
    await fetch(`${address}api/run`),
    await fetch(link('api/course')),
    await fetch(`${address}api/printings`),
    await fetch(`${address}nothing`),
    await fetch(`${address}api/print`, { method: 'POST' }),
  ]
  for (const { headers, url } of answers) {
    assert.equal(headers.get('cache-control'), 'no-store', url)
    assert.equal(headers.get('x-content-type-options'), 'nosniff', url)
    assert.equal(headers.get('x-frame-options'), 'DENY', url)
    assert.equal(headers.get('content-security-policy'), "frame-ancestors 'none'", url)
    assert.equal(headers.get('cross-origin-resource-policy'), 'same-origin', url)
  }
})

test('an address that Egret does not have is not found, whatever file lies there', async t => {
  const { data, refusal } = await openEgret(t)
  const { code } = await print(data)
  for (const path of [
    'nothing',
    'api/nothing',
    `files/printings/${code}/printing.json`,
    `files/printings/..%2F${code}/papers.pdf`,
    'files/printings/%2e%2e/papers.pdf',
    `files/printings/${code}/papers.pdf/x`,
    `files/printings/${code}/crops/0/name.png`,
    `files/printings/${code}/crops/1/name.png/x`,
    `api/printings/${code}/papers`,
    'api/quizzes/none',
    `api/printings/..%2F${code}/grades.csv`,
    'api/state',
  ]) {
    assert.equal((await refusal(path)).status, 404, path)
  }
})
