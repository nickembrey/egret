import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { readFiles } from '../../src/commands/read'
import { loadResults } from '../../src/grades/results'
import { namesReport } from '../../src/names/read-names'
import type { NameReader } from '../../src/names/reader'
import { sampleData } from '../support/data'
import { brokenReader, outcome, reads, unwantedReader } from '../support/names'
import { print, printingFolder } from '../support/printings'
import { pictureOfPage, readPrinted } from '../support/scans'

const ONE_NOT_READ = '1 name was not read; --no-names reads scans without them'

/** One printed paper in a file, `pages`: what is said of its two pages, and `readWith`: the read
 * command on this file and any others, with this name reader. */
async function paperToRead() {
  const data = await sampleData()
  const { code } = await print(data)
  const file = join(printingFolder(data, code), 'papers.pdf')
  const pages = [`papers.pdf page 1: ${code}-001 page 1`, `papers.pdf page 2: ${code}-001 page 2`]
  const readWith = (load: () => Promise<NameReader>, ...others: string[]) =>
    readFiles(data, [file, ...others], { names: true, load })
  return { data, code, file, pages, readWith }
}

test('the read command reads the names of the printings just scanned, and of no others', async () => {
  const { data, code, pages, readWith } = await paperToRead()
  // Another scanned printing is damaged. It is not one of this command's, and does not stop it.
  const other = await print(data)
  await readPrinted(data, other.code, 'other.pdf')
  await writeFile(join(printingFolder(data, other.code), 'printing.json'), '{')
  let loaded = 0
  const said = await readWith(() => {
    loaded++
    return reads('Ada Example')()
  })
  assert.deepEqual(said, {
    lines: [...pages, 'names: 1 read, as suggestions; a paper has a name once you set it'],
    problems: [],
  })
  assert.equal((await loadResults(data, code)).papers['1']!.nameGuess!.text, 'Ada Example')
  assert.equal(loaded, 1)
})

test('told to leave the names, the command does not load the reader', async () => {
  const { data, file, pages } = await paperToRead()
  const said = await readFiles(data, [file], { names: false, load: unwantedReader })
  assert.deepEqual(said, { lines: pages, problems: [] })
})

test('when the reader does not load, the scans are still said, with the reason for the names', async () => {
  const { data, pages, readWith } = await paperToRead()
  const { lines, problems } = await readWith(brokenReader, join(data, 'gone.pdf'))
  assert.deepEqual(lines.slice(0, 2), pages)
  assert.equal(lines[3], 'names: NOT READ (1): the name reader did not load: bad wasm')
  assert.deepEqual(problems, [ONE_NOT_READ, '1 page or file was not read'])
})

test('a name that is not read fails the command, even when every page was read', async () => {
  const unloaded = await (await paperToRead()).readWith(brokenReader)
  assert.equal(unloaded.lines.length, 3)
  assert.deepEqual(unloaded.problems, [ONE_NOT_READ])
  const { code, readWith } = await paperToRead()
  const { lines, problems } = await readWith(reads(new Error('the picture is damaged')))
  assert.equal(lines[2], `names: NOT READ: ${code}-001: the picture is damaged`)
  assert.deepEqual(problems, [ONE_NOT_READ])
})

test('a paper scanned without the page with its name box fails the command too', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const back = join(data, 'back.png')
  await writeFile(back, await pictureOfPage(data, code, 2))
  const { lines, problems } = await readFiles(data, [back], { names: true, load: unwantedReader })
  assert.equal(
    lines.at(-1),
    `names: ${code}-001: page 1, which has its name box, has not been scanned`,
  )
  assert.deepEqual(problems, [ONE_NOT_READ])
})

test('when reading the names fails outright, the scans are still said, with the failure', async () => {
  const { data, code, pages, readWith } = await paperToRead()
  const { lines, problems } = await readWith(async () => {
    const other = JSON.stringify({ format: 'something-else' })
    await writeFile(join(printingFolder(data, code), 'results.json'), other)
    return reads('Ada Example')()
  })
  assert.deepEqual(lines, pages)
  assert.match(problems.join('\n'), /^the names were not read: .*unreadable results file$/)
})

test('nothing is said of names when none waited', () => {
  assert.deepEqual(namesReport(outcome()), [])
})

test('names read, boxes that are empty and boxes not read each have their line', () => {
  const problems = ['ABCD-003: the picture could not be opened']
  assert.deepEqual(namesReport(outcome({ read: 2, empty: 1, waiting: 1, problems })), [
    'names: 2 read, as suggestions; a paper has a name once you set it',
    'names: 1 name box holds nothing that could be read',
    'names: NOT READ: ABCD-003: the picture could not be opened',
  ])
})

test('a page still to be scanned, and a reader that did not load, are said as they are', () => {
  const unscanned = ['ABCD-002: page 1, which has its name box, has not been scanned']
  assert.deepEqual(namesReport(outcome({ unscanned })), [
    'names: ABCD-002: page 1, which has its name box, has not been scanned',
  ])
  const unavailable = 'the name reader did not load: bad wasm'
  assert.deepEqual(namesReport(outcome({ empty: 2, waiting: 3, unavailable })), [
    'names: 2 name boxes hold nothing that could be read',
    'names: NOT READ (3): the name reader did not load: bad wasm',
  ])
})
