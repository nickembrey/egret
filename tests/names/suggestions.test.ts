import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { saveCorrections } from '../../src/grades/corrections'
import { gradePrinting } from '../../src/grades/grade-paper'
import { readNames } from '../../src/names/read-names'
import { nameSuggestions } from '../../src/names/suggestions'
import { readScan } from '../../src/scan/read-scan'
import { gradesLines } from '../support/grading'
import { reads, threeNameBoxesRead } from '../support/names'
import { pictureOfPage } from '../support/scans'

// Of the three papers in these tests a name was read on the first, the second's box was found
// empty, and the third's could not be read.

test('with no roster, a name is suggested as it was read, and an empty box is counted', async () => {
  const { data, code } = await threeNameBoxesRead()
  assert.deepEqual(await nameSuggestions(data, code), {
    names: { 1: { text: 'EXAMPLE, ADA', match: null } },
    waiting: 1,
    empty: 1,
    unscanned: 0,
  })
})

test('a roster made afterwards counts at once, and stays as the instructor wrote it', async () => {
  const { data, code } = await threeNameBoxesRead()
  const roster = 'Ada Example\r\nAdam Example\r\n\r\n'
  const file = join(data, 'roster.txt')
  await writeFile(file, roster)
  const { names } = await nameSuggestions(data, code)
  assert.deepEqual(names, { 1: { text: 'EXAMPLE, ADA', match: 'Ada Example' } })
  assert.equal(await readFile(file, 'utf8'), roster)
})

test('a suggestion is not the name of a paper, on the page or in the grades', async () => {
  const { data, code } = await threeNameBoxesRead()
  await writeFile(join(data, 'roster.txt'), 'Ada Example\n')
  assert.equal((await nameSuggestions(data, code)).names['1']!.match, 'Ada Example')
  const { papers } = await gradePrinting(data, code)
  assert.deepEqual(
    papers.map(paper => paper.name),
    ['', '', ''],
  )
  const [, first] = await gradesLines(data, code)
  assert.ok(first!.startsWith(`${code}-001,,`))
})

test('nothing is suggested for a paper with a name, or for a new scan until it is read', async () => {
  const { data, code } = await threeNameBoxesRead()
  await writeFile(join(data, 'roster.txt'), 'Ada Example\nAdam Example\n')
  await saveCorrections(data, code, 1, { name: 'Adam Example' })
  await readScan(data, await pictureOfPage(data, code, 3), 'paper-2-again.png')
  assert.deepEqual(await nameSuggestions(data, code), {
    names: {},
    waiting: 2,
    empty: 0,
    unscanned: 0,
  })
  await readNames(data, [code], reads('Ada Example', 'Dana Sample'))
  const { names } = await nameSuggestions(data, code)
  assert.deepEqual(names['2'], { text: 'Ada Example', match: 'Ada Example' })
})
