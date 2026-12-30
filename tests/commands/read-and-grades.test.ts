import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { sampleData } from '../support/data'
import { printByCommand, runEgret } from '../support/egret'
import { printingFolder } from '../support/printings'
import { pictureOfPage, sheetWith } from '../support/scans'

/** A folder with an empty sheet's scan in it, and `read`: the command, with the names left alone.
 */
async function folderToRead() {
  const data = await sampleData()
  const back = join(data, 'back.png')
  await writeFile(back, sheetWith().toBuffer('image/png'))
  const read = (...files: string[]) => runEgret(data, 'read', '--no-names', ...files)
  return { data, back, read }
}

test('the read command says which paper each page is, and the grades command prints the grades', async () => {
  const { data, back, read } = await folderToRead()
  const code = printByCommand(data, 1)
  const { status, stdout, stderr } = read(join(printingFolder(data, code), 'papers.pdf'), back)
  assert.deepEqual([status, stderr], [0, ''])
  assert.deepEqual(stdout.split('\n'), [
    `papers.pdf page 1: ${code}-001 page 1`,
    `papers.pdf page 2: ${code}-001 page 2`,
    'back.png page 1: blank page, passed over',
    '1 blank page passed over',
    '',
  ])
  assert.deepEqual(runEgret(data, 'grades', code).stdout.split('\n'), [
    'paper,name,earned,possible,not yet graded,pages not scanned,q.loop-count,q.loop-last,q.division,q.keyword,q.while-zero',
    `${code}-001,,0,10,0,,0,0,0,0,0`,
    '',
  ])
})

test('the read command counts what was not read', async () => {
  const { data, read } = await folderToRead()
  const notes = join(data, 'notes.txt')
  await writeFile(notes, 'not a scan')
  const { status, stdout, stderr } = read(notes)
  assert.equal(status, 1)
  assert.match(
    stdout,
    /^notes\.txt page 1: NOT READ: notes\.txt is not a PDF, PNG or JPEG that can be opened here/,
  )
  assert.equal(stderr, 'egret: 1 page or file was not read\n')
})

test('a file that is not there is said, and the files after it are still read', async () => {
  const { data, back, read } = await folderToRead()
  const { status, stdout } = read(join(data, 'gone.pdf'), back)
  assert.equal(status, 1)
  assert.match(
    stdout,
    /^gone\.pdf: NOT READ: ENOENT[^\n]*\nback\.png page 1: blank page, passed over\n1 blank page passed over\n$/,
  )
})

test('the grades command says how many papers have no row, and which printing is not there', async () => {
  const { data, read } = await folderToRead()
  const code = printByCommand(data, 2)
  const front = join(data, 'first.png')
  await writeFile(front, await pictureOfPage(data, code, 1))
  read(front)
  const { status, stdout, stderr } = runEgret(data, 'grades', code)
  assert.deepEqual([status, stdout.split('\n').length], [0, 3])
  assert.equal(stderr, 'egret: 1 of 2 papers has not been scanned and has no row\n')
  const none = runEgret(data, 'grades', 'ZZZZ')
  assert.deepEqual([none.status, none.stderr], [1, `egret: there is no printing ZZZZ in ${data}\n`])
})
