import assert from 'node:assert/strict'
import test from 'node:test'
import { locatePage } from '../../src/scan/find-page'
import { sampleData } from '../support/data'
import { print, printedPapers } from '../support/printings'
import { pagesOf } from '../support/scans'

test('a page is known by its code, and its place by the four marks in its corners', async () => {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2 })
  const pages = await pagesOf(await printedPapers(data, code))
  assert.deepEqual(
    pages.map(page => {
      const found = locatePage(page)
      return [found.printing, found.paper, found.page, found.marksFound]
    }),
    [
      [code, 1, 1, 4],
      [code, 1, 2, 4],
      [code, 2, 1, 4],
      [code, 2, 2, 4],
    ],
  )
})

/** A PDF of one page with nothing on it. */
const EMPTY_PAGE =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'

test('a page without a code is refused with the reason', async () => {
  const [page] = await pagesOf(Buffer.from(EMPTY_PAGE))
  assert.throws(() => locatePage(page!), /no page code found/)
})
