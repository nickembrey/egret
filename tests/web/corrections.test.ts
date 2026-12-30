import assert from 'node:assert/strict'
import { rename, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import type { PrintingForScreen } from '../../src/web/printing-for-screen'
import { gradesLines } from '../support/grading'
import { openScannedPapers, said, showPrinting } from '../support/printing-screen'
import { historyOf, print, printingFolder } from '../support/printings'
import { openEgret } from '../support/server'

test('the instructor says what a box holds, and takes it back', async t => {
  const { shown, say } = await openScannedPapers(t)
  const before = await shown()
  await say(1, { corrections: { division: '4', keyword: '0,1' } })
  const corrected = await shown()
  assert.notEqual(corrected.fingerprint, before.fingerprint)
  assert.deepEqual(
    corrected.papers[0]!.answers.filter(answer => answer.corrected).map(answer => [
      answer.key,
      answer.status,
      answer.said,
    ]),
    [
      ['division', 'correct', '4'],
      ['keyword', 'wrong', '0,1'],
    ],
  )
  await say(1, { corrections: { keyword: null } })
  const [, , division, keyword] = (await shown()).papers[0]!.answers
  assert.deepEqual([division!.corrected, keyword!.corrected], [true, false])
})

test('a name and what a box holds reach the grades', async t => {
  const { data, code, say } = await openScannedPapers(t)
  await say(1, { corrections: { division: '4' }, name: 'Lovelace, Ada' })
  const [, row] = await gradesLines(data, code)
  assert.equal(row, `${code}-001,"Lovelace, Ada",2,10,0,,0,0,2,0,0`)
})

test('what is neither a name nor what a box can hold is refused', async t => {
  const { egret, code, sayInVain } = await openScannedPapers(t)
  for (const wrong of [
    { corrections: { division: 7 } },
    { corrections: [] },
    { name: 5 },
    { name: '' },
    { name: '  ' },
    {},
    { corrections: { nothing: '1' } },
    { corrections: { keyword: '5' } },
    { points: 3 },
  ]) {
    assert.equal((await sayInVain(1, wrong)).status, 400, JSON.stringify(wrong))
  }
  assert.equal((await sayInVain(9, { name: 'Nobody' })).status, 400)
  // The fingerprint of what the screen read must be sent with it.
  const withoutState = { corrections: { keyword: null } }
  const { status } = await egret.refusal(`api/printings/${code}/papers/1`, withoutState)
  assert.equal(status, 400)
})

test('of two screens that read the printing alike, the first to speak is taken', async t => {
  // The fingerprint is checked and the change made in one step, with nothing coming between.
  const { egret, code, shown } = await openScannedPapers(t)
  const { fingerprint } = await shown()
  const speak = async (keyword: string) => {
    const change = { corrections: { keyword }, fingerprint }
    const answer = await egret.ask(`api/printings/${code}/papers/1`, change)
    return { keyword, status: answer.status, answered: await answer.json() }
  }
  const spoken = await Promise.all([speak('0'), speak('2')])
  const [taken, refused] = spoken.sort((one, other) => one.status - other.status)
  assert.deepEqual([taken!.status, refused!.status], [200, 409])
  const { error } = refused!.answered as { error: string }
  assert.match(error, /has changed since this screen was read/)
  const view = taken!.answered as PrintingForScreen
  assert.equal(view.papers[0]!.answers[3]!.said, taken!.keyword)
  assert.equal((await shown()).papers[0]!.answers[3]!.said, taken!.keyword)
})

test('what cannot be kept is not told in the history as done', async t => {
  const { data, code, shown, sayInVain } = await openScannedPapers(t)
  const before = await historyOf(data, code)
  // Reading follows a link and writing refuses one, so the results can be read and not kept.
  const results = join(printingFolder(data, code), 'results.json')
  const elsewhere = join(printingFolder(data, code), 'results-kept.json')
  await rename(results, elsewhere)
  await symlink(elsewhere, results)
  const change = { corrections: { keyword: '2' }, name: 'Not Kept' }
  const { status, error } = await sayInVain(1, change)
  assert.equal(status, 400)
  assert.match(error, /is a link/)
  assert.deepEqual(await historyOf(data, code), before)
  const [paper] = (await shown()).papers
  assert.deepEqual([paper!.name, paper!.answers[3]!.corrected], ['', false])
})

test('a paper can be named before any page of it is scanned', async t => {
  const egret = await openEgret(t)
  const { code } = await print(egret.data)
  const named = await said(egret, code, { name: 'Set Early' })
  await egret.post(`api/printings/${code}/papers/1`, named)
  const [paper] = (await showPrinting(egret, code)).papers
  assert.equal(paper!.name, 'Set Early')
  // It has no scan for its name box or its answers, and so no picture.
  assert.deepEqual([paper!.scanned, paper!.nameScan], [false, null])
  assert.deepEqual(
    paper!.answers.map(answer => [answer.scan, answer.status]),
    Array.from({ length: 5 }, () => [null, 'missing']),
  )
  const picture = await egret.refusal(`files/printings/${code}/crops/1/name.png`)
  assert.equal(picture.status, 404)
})

test('a printing that is not there is said to be that, whatever is asked of it', async t => {
  const { refusal } = await openEgret(t)
  const notThere = { status: 404, error: 'there is no printing ZZZZ in the data folder' }
  assert.deepEqual(await refusal('api/printings/ZZZZ'), notThere)
  assert.deepEqual(await refusal('files/printings/ZZZZ/crops/1/name.png'), notThere)
  const named = { name: 'A', fingerprint: 'x' }
  assert.deepEqual(await refusal('api/printings/ZZZZ/papers/1', named), notThere)
})
