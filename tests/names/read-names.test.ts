import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { saveCorrections } from '../../src/grades/corrections'
import { loadResults } from '../../src/grades/results'
import { readNames } from '../../src/names/read-names'
import { nameSuggestions } from '../../src/names/suggestions'
import { readScan } from '../../src/scan/read-scan'
import { sampleData } from '../support/data'
import { gradeOf } from '../support/grading'
import {
  brokenReader,
  frontsScanned,
  outcome,
  reads,
  threeNameBoxesRead,
  unwantedReader,
} from '../support/names'
import { historyOf, print, printingFolder } from '../support/printings'
import { pictureOfPage } from '../support/scans'
import { NAME_CROP } from '../../src/storage/paths'

// In most of these tests a stand-in takes the place of the model: what matters is what is done
// with what it reads.

test('each name box is counted as read, as empty, or as still waiting with the reason', async () => {
  const { code, found } = await threeNameBoxesRead()
  const problems = [`${code}-003: the picture is damaged`]
  assert.deepEqual(found, outcome({ read: 1, empty: 1, waiting: 1, problems }))
})

test('the history has each reading, with the scan it was read from and when', async () => {
  const { data, code } = await threeNameBoxesRead()
  const { papers } = await loadResults(data, code)
  const lines = (await historyOf(data, code)).filter(line => line.event === 'name-read')
  assert.deepEqual(
    lines.map(line => [line.paper, line.scan, line.text]),
    [
      [1, papers['1']!.pages['1']!.scan, 'EXAMPLE, ADA'],
      [2, papers['2']!.pages['1']!.scan, ''],
    ],
  )
  for (const { at, readAt } of lines) {
    assert.ok(!Number.isNaN(Date.parse(at)) && !Number.isNaN(Date.parse(readAt!)))
    // A name is not read after its line was written.
    assert.ok(readAt! <= at)
  }
  assert.ok(lines[0]!.readAt! <= lines[1]!.readAt!)
})

test('a page scanned again is read again, and a paper with a name is left alone', async () => {
  const { data, code } = await threeNameBoxesRead()
  await saveCorrections(data, code, 1, { name: 'Adam Example' })
  await readScan(data, await pictureOfPage(data, code, 3), 'paper-2-again.png')
  // The second paper waits again, from its new scan, and the third is tried again too.
  const again = await readNames(data, [code], reads('Ada Example', 'Dana Sample'))
  assert.deepEqual(again, outcome({ read: 2 }))
  const { papers } = await loadResults(data, code)
  assert.deepEqual(
    ['1', '2', '3'].map(paper => papers[paper]!.name),
    ['Adam Example', '', ''],
  )
})

test('when the name reader does not load, the reason is said and the paper waits', async () => {
  const { data, code } = await frontsScanned(1)
  const unavailable = 'the name reader did not load: bad wasm'
  assert.deepEqual(
    await readNames(data, [code], brokenReader),
    outcome({ waiting: 1, unavailable }),
  )
  const suggestions = await nameSuggestions(data, code)
  assert.deepEqual(suggestions, { names: {}, waiting: 1, empty: 0, unscanned: 0 })
  const { name, nameGuess } = (await loadResults(data, code)).papers['1']!
  assert.deepEqual([name, nameGuess], ['', undefined])
})

test('without the name reader the answers are read, and names are typed by hand', async () => {
  const data = await sampleData()
  const { code } = await print(data)
  const [page] = await readScan(data, await pictureOfPage(data, code, 1), 'page-1.png')
  assert.equal(page!.error, undefined)
  await readNames(data, [code], brokenReader)
  const { answers } = (await loadResults(data, code)).papers['1']!
  assert.ok(Object.keys(answers).length > 0)
  // The picture of the name box is there for typing the name beside.
  const picture = await stat(join(printingFolder(data, code), 'crops', '1', NAME_CROP))
  assert.ok(picture.size > 0)
  await saveCorrections(data, code, 1, { name: 'Ada Example' })
  assert.equal((await gradeOf(data, code)).name, 'Ada Example')
})

test('the reader is not even asked for when every paper has a name', async () => {
  const { data, code } = await frontsScanned(1)
  await saveCorrections(data, code, 1, { name: 'Ada Example' })
  assert.deepEqual(await readNames(data, [code], brokenReader), outcome())
  const suggestions = await nameSuggestions(data, code)
  assert.deepEqual(suggestions, { names: {}, waiting: 0, empty: 0, unscanned: 0 })
})

test('a paper scanned without the page with its name box is said, until it has a name', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  // The first paper's second page only, and nothing of the second paper.
  await readScan(data, await pictureOfPage(data, code, 2), 'back.png')
  const unscanned = [`${code}-001: page 1, which has its name box, has not been scanned`]
  assert.deepEqual(await readNames(data, [code], unwantedReader), outcome({ unscanned }))
  const suggestions = await nameSuggestions(data, code)
  assert.deepEqual(suggestions, { names: {}, waiting: 0, empty: 0, unscanned: 1 })
  await saveCorrections(data, code, 1, { name: 'Ada Example' })
  assert.deepEqual((await readNames(data, [code], unwantedReader)).unscanned, [])
})
