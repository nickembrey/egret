import assert from 'node:assert/strict'
import { readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { readFiles } from '../../src/commands/read'
import type { ZipReport } from '../../src/web/answers/scans'
import { print, printedPapers } from '../support/printings'
import { openEgret } from '../support/server'

/** A zip file as a Mac makes one of a folder: the scan of two papers in it twice, a picture that
 * cannot be opened, another file, and two that the Mac adds. */
async function zipOfScans(data: string): Promise<Uint8Array> {
  const { code } = await print(data, { copies: 2 })
  const papers = await printedPapers(data, code)
  const noScan = Buffer.from('no scan')
  return zipSync({
    'class/10.pdf': papers,
    'class/2.pdf': papers,
    'class/3.png': noScan,
    'class/notes.txt': noScan,
    '__MACOSX/class/._2.pdf': noScan,
    'class/.DS_Store': noScan,
  })
}

test("a zip file's scans are read in the order of their names, and its other files counted", async t => {
  const { data, post } = await openEgret(t)
  const { files, others } = await post<ZipReport>('api/zips', await zipOfScans(data))
  const papersIn = files.map(({ name, pages = [] }) => [
    name,
    pages.filter(page => page.paper).length,
  ])
  assert.deepEqual(papersIn, [
    ['class/2.pdf', 4],
    ['class/3.png', 0],
    ['class/10.pdf', 4],
  ])
  // What the Mac added is not counted.
  assert.equal(others, 1)
  assert.equal((await readdir(join(data, 'scans'))).length, 3)
})

test('a zip file that cannot be opened is refused', async t => {
  const { refusal } = await openEgret(t)
  const { error } = await refusal('api/zips', Buffer.from('no scan'))
  assert.match(error, /the zip file could not be opened/)
})

test('the read command reads a zip file as the page does', async t => {
  const { data } = await openEgret(t)
  const file = join(data, 'class.zip')
  await writeFile(file, await zipOfScans(data))
  const { lines, problems } = await readFiles(data, [file], { names: false })
  const said = lines.join('\n')
  assert.equal(lines.filter(line => /pdf page \d: \w{4}-/.test(line)).length, 8, said)
  assert.ok(lines.includes('class.zip: 3 scanned files, and 1 of another kind passed over'), said)
  assert.equal(problems.length, 1)
})
