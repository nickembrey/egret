import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { loadResults } from '../../src/grades/results'
import { print, printedPapers } from '../support/printings'
import { openEgret, sendScan } from '../support/server'

test('a scanned file is read, and the page is told which printing each of its pages is of', async t => {
  const egret = await openEgret(t)
  const { code } = await print(egret.data, { copies: 2 })
  const report = await sendScan(egret, 'class.pdf', await printedPapers(egret.data, code))
  assert.deepEqual(
    report.map(({ page, printing }) => [page, printing]),
    [
      [1, code],
      [2, code],
      [3, code],
      [4, code],
    ],
  )
})

test('no name is read from a scan, as with the read command told to leave names unread', async t => {
  const egret = await openEgret(t, () => assert.fail('what reads names was loaded'))
  const { code } = await print(egret.data)
  await sendScan(egret, 'class.pdf', await printedPapers(egret.data, code))
  const { papers } = await loadResults(egret.data, code)
  assert.equal(papers['1']!.nameGuess, undefined)
})

test('a scanned file is kept whole, under a name made from its own', async t => {
  const egret = await openEgret(t)
  const { code } = await print(egret.data)
  const papers = await printedPapers(egret.data, code)
  // What is no plain letter, digit, dot or dash becomes an underscore.
  for (const [name, keptAs] of [
    ['class.pdf', /-class\.pdf$/],
    ['Quiz 1 – García.pdf', /-Quiz_1___Garc_a\.pdf$/],
  ] as const) {
    assert.equal((await sendScan(egret, name, papers)).length, 2)
    const kept = (await readdir(join(egret.data, 'scans'))).filter(file => keptAs.test(file))
    assert.equal(kept.length, 1, name)
    assert.ok((await readFile(join(egret.data, 'scans', kept[0]!))).equals(papers), name)
  }
  assert.equal((await readdir(join(egret.data, 'scans'))).length, 2)
})

test('a scanned file whose name is too long to keep is refused', async t => {
  const { refusal } = await openEgret(t)
  const { error } = await refusal(`api/scans?name=${'x'.repeat(151)}.pdf`, Buffer.from('a scan'))
  assert.match(error, /name is too long to keep/)
})
