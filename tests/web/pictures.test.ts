import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { openScannedPapers } from '../support/printing-screen'
import { printingFolder } from '../support/printings'
import { readPrinted } from '../support/scans'

/** The printing's papers with their scans, and `pictureOf`: how a link to one of a paper's pictures
 * is answered. */
async function openPictures(t: TestContext) {
  const opened = await openScannedPapers(t)
  const { egret, code } = opened
  const pathOf = (paper: number, picture: string) =>
    `files/printings/${code}/crops/${paper}/${picture}`
  const pictureOf = (paper: number, picture: string, scan?: string | null) =>
    fetch(egret.link(pathOf(paper, picture), scan ? { scan } : {}))
  return { ...opened, pathOf, pictureOf }
}

test('the pictures of a name box and of an answer are given', async t => {
  const { shown, pictureOf } = await openPictures(t)
  const { papers, namePicture } = await shown()
  const division = papers[0]!.answers[2]!
  const keyword = papers[1]!.answers[3]!
  for (const image of [
    await pictureOf(1, namePicture, papers[0]!.nameScan),
    await pictureOf(1, division.picture, division.scan),
    await pictureOf(2, keyword.picture, keyword.scan),
  ]) {
    assert.equal(image.status, 200, image.url)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(image.headers.get('cross-origin-resource-policy'), 'same-origin')
    const content = Buffer.from(await image.arrayBuffer())
    assert.equal(content.subarray(1, 4).toString(), 'PNG')
  }
})

test('only the pictures a paper has are given, by the names Egret keeps them under', async t => {
  const { egret, data, code, pathOf } = await openPictures(t)
  const other = join(printingFolder(data, code), 'crops', '1', 'other.png')
  await writeFile(other, 'not a picture of this paper')
  for (const path of [
    pathOf(1, 'other.png'),
    pathOf(3, 'name.png'),
    pathOf(1, 'q-nothing.png'),
    pathOf(1, 'q-division.png/x'),
  ]) {
    assert.equal((await egret.refusal(path)).status, 404, path)
  }
})

test('a picture is given only when asked for by the scan its page was last read from', async t => {
  // So a screen read before the page was scanned again is not shown the new picture as the old one.
  const { data, code, shown, pictureOf } = await openPictures(t)
  const scanOfDivision = async () => (await shown()).papers[0]!.answers[2]!.scan
  const statusFor = async (scan?: string | null) =>
    (await pictureOf(1, 'q-division.png', scan)).status
  const earlier = await scanOfDivision()
  assert.equal(await statusFor(earlier), 200)
  assert.equal(await statusFor(), 409)
  await readPrinted(data, code, 'again.pdf')
  assert.equal(await statusFor(earlier), 409)
  assert.equal(await statusFor(await scanOfDivision()), 200)
})

test('a picture asked for without the run of Egret is refused', async t => {
  const { egret, pathOf } = await openPictures(t)
  const { status } = await fetch(`${egret.address}${pathOf(1, 'q-division.png')}`)
  assert.equal(status, 409)
})
