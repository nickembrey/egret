import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { saveCorrections } from '../../src/grades/corrections'
import { loadResults } from '../../src/grades/results'
import { readScan } from '../../src/scan/read-scan'
import { sampleData } from '../support/data'
import { historyOf, print, printedPapers } from '../support/printings'
import { pictureOfPage, readPrinted } from '../support/scans'

test('two scans of one name, and a student name saved meanwhile, are all kept', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const [first, second] = await Promise.all([
    readPrinted(data, code, 'same.pdf'),
    readPrinted(data, code, 'same.pdf'),
    saveCorrections(data, code, 2, { name: 'Ada Lovelace' }),
  ])
  assert.equal((await readdir(join(data, 'scans'))).length, 2)
  assert.deepEqual(
    [...first, ...second].map(page => page.error),
    Array.from({ length: 8 }, () => undefined),
  )
  const { papers } = await loadResults(data, code)
  assert.equal(papers['2']!.name, 'Ada Lovelace')
  assert.deepEqual(Object.keys(papers['1']!.pages), ['1', '2'])
  assert.deepEqual(Object.keys(papers['2']!.pages), ['1', '2'])
})

test('scans given together are read one after another', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const [all, one] = [await printedPapers(data, code), await pictureOfPage(data, code, 1)]
  // The whole file's four pages are read before the one page given at the same moment.
  await Promise.all([readScan(data, all, 'all.pdf'), readScan(data, one, 'one.png')])
  const read = (await historyOf(data, code)).filter(line => line.event === 'page-read')
  assert.deepEqual(
    read.map(line => line.scan!.replace(/^.*Z-/, '')),
    ['all.pdf#1', 'all.pdf#2', 'all.pdf#3', 'all.pdf#4', 'one.png#1'],
  )
})

test('twelve changes at once, each to its own answer or name, are all kept', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  await readPrinted(data, code)
  const keys = ['loop-count', 'loop-last', 'division', 'keyword', 'while-zero']
  const changesOf = (paper: number) => [
    saveCorrections(data, code, paper, { name: `Student ${paper}` }),
    ...keys.map(key => saveCorrections(data, code, paper, { corrections: { [key]: '1' } })),
  ]
  await Promise.all([...changesOf(1), ...changesOf(2)])
  const { papers } = await loadResults(data, code)
  for (const paper of ['1', '2']) {
    const { name, answers } = papers[paper]!
    assert.equal(name, `Student ${paper}`)
    assert.deepEqual(
      keys.map(key => answers[key]!.correction),
      ['1', '1', '1', '1', '1'],
    )
  }
})
