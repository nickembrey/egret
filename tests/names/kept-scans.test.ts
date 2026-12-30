import assert from 'node:assert/strict'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { loadResults } from '../../src/grades/results'
import { readNames } from '../../src/names/read-names'
import { nameSuggestions } from '../../src/names/suggestions'
import { nameBoxOf, type Printing } from '../../src/printing/record'
import { pngFrom } from '../../src/scan/open-scan'
import type { Gray } from '../../src/scan/pixels'
import { readScan } from '../../src/scan/read-scan'
import { sampleData } from '../support/data'
import { frontsScanned, outcome, reads } from '../support/names'
import { historyOf, print, printingFolder } from '../support/printings'
import { pictureOfPage } from '../support/scans'
import { NAME_CROP } from '../../src/storage/paths'

// A name is read from the scan that was kept, and is known to be that scan's.

const sizeOf = ({ width, height }: Gray) => `${width} by ${height}`

/** A stand-in for the name reader that answers with the size of the picture it was shown. */
const saysSize = () => Promise.resolve((picture: Gray) => Promise.resolve(sizeOf(picture)))

/** The size of the first paper's name box, at three samples a point. */
function nameBoxSize({ papers }: Printing): string {
  const [, , width, height] = nameBoxOf(papers[0]!)!.rect
  return `${Math.round(width * 3)} by ${Math.round(height * 3)}`
}

/** One scanned paper. `scanAgain` scans its first page once more, `scan` says which scan its name
 * is to be read from, and `namesRead` gives the scan and the text of each reading so far. */
async function onePaper() {
  const { data, printing, code } = await frontsScanned(1)
  const front = await pictureOfPage(data, code, 1)
  const scanAgain = () => readScan(data, front, 'second.png')
  const scan = async () => (await loadResults(data, code)).papers['1']!.pages['1']!.scan
  const namesRead = async () =>
    (await historyOf(data, code))
      .filter(line => line.event === 'name-read')
      .map(line => [line.scan, line.text])
  return { data, code, size: nameBoxSize(printing), scanAgain, scan, namesRead }
}

test('a page scanned again while its name is read is read again, from its new scan', async () => {
  const { data, code, size, scanAgain, scan, namesRead } = await onePaper()
  const firstScan = await scan()
  const scannedMeanwhile = () =>
    Promise.resolve(async (picture: Gray) => {
      await scanAgain()
      return sizeOf(picture)
    })
  assert.deepEqual(await readNames(data, [code], scannedMeanwhile), outcome({ waiting: 1 }))
  const secondScan = await scan()
  assert.notEqual(secondScan, firstScan)
  assert.equal((await loadResults(data, code)).papers['1']!.nameGuess, undefined)
  assert.deepEqual(await namesRead(), [[firstScan, size]])
  assert.deepEqual(await readNames(data, [code], saysSize), outcome({ read: 1 }))
  assert.deepEqual(await namesRead(), [
    [firstScan, size],
    [secondScan, size],
  ])
})

test('the one picture of the name box, kept to look at, is not what the name is read from', async () => {
  const { data, code, size, scanAgain, scan, namesRead } = await onePaper()
  await scanAgain()
  const folder = join(printingFolder(data, code), 'crops', '1')
  const pictures = (await readdir(folder)).filter(name => name.startsWith('name'))
  assert.deepEqual(pictures, [NAME_CROP])
  const other = { width: 30, height: 30, data: new Uint8Array(900).fill(255) }
  await writeFile(join(folder, NAME_CROP), pngFrom(other))
  assert.deepEqual(await readNames(data, [code], saysSize), outcome({ read: 1 }))
  assert.deepEqual(await namesRead(), [[await scan(), size]])
})

test('no name is read from a kept scan that is gone, or is not the page its record says', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  await readScan(data, await pictureOfPage(data, code, 1), 'one.png')
  await readScan(data, await pictureOfPage(data, code, 3), 'two.png')
  const scans = await readdir(join(data, 'scans'))
  const kept = (name: string) => {
    const file = scans.find(scan => scan.endsWith(name))!
    return join(data, 'scans', file)
  }
  // The first paper's scan is put in place of the second's, and is itself moved away.
  await writeFile(kept('-two.png'), await readFile(kept('-one.png')))
  await rename(kept('-one.png'), join(data, 'gone.png'))

  const found = await readNames(data, [code], reads('Ada Example', 'Ada Example'))
  const { problems } = found
  assert.deepEqual(found, outcome({ waiting: 2, problems }))
  assert.equal(problems.length, 2)
  assert.match(
    problems[0]!,
    new RegExp(`^${code}-001: the kept scan .*-one\\.png could not be opened: ENOENT`),
  )
  assert.match(
    problems[1]!,
    new RegExp(
      `^${code}-002: page 1 of the kept scan .*-two\\.png could not be read again: it is not the page the record says$`,
    ),
  )
  assert.deepEqual((await nameSuggestions(data, code)).names, {})
})
