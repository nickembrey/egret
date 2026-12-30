/** Sends scanned files to be read, and says what came of each. */
import type { PageReport } from '../../src/scan/read-scan'
import { messageOf } from '../../src/shared/errors'
import type { ZipReport } from '../../src/web/answers/scans'
import { type Child, h, nodesIn } from '../shared/element'
import type { GivenFile } from '../shared/files'
import { upload } from '../shared/server'
import { counted } from '../shared/wording'

const SCANS = /\.(pdf|png|jpe?g|zip)$/i

/** Reads the files given, one after another, and calls `done` after the last. One that cannot be
 * read is said in its place in the report, and the files after it are still read. */
export async function readScans(
  given: GivenFile[],
  report: HTMLElement,
  done: () => Promise<void>,
): Promise<void> {
  const scans = given.filter(({ name }) => SCANS.test(name))
  if (!scans.length) {
    throw new Error(
      given.length
        ? 'There is no PDF, PNG, JPEG or zip file in that.'
        : 'There is no file in that.',
    )
  }
  try {
    for (const [index, scan] of scans.entries()) {
      const progress = `Reading… (${index + 1} of ${scans.length})`
      const line = fileReport(scan.name, h('div', { class: 'quiet' }, progress))
      report.append(line)
      line.replaceWith(...nodesIn(await readFile(scan)))
    }
    report.append(...nodesIn(passedOver(given.length - scans.length)))
  } finally {
    await done()
  }
}

/** What came of one file. A zip file is opened by Egret itself, and has a report for each scan in
 * it. */
async function readFile({ name, file }: GivenFile): Promise<Child> {
  try {
    if (/\.zip$/i.test(name)) return zipReport(name, await upload<ZipReport>('/api/zips', file))
    const address = `/api/scans?name=${encodeURIComponent(file.name)}`
    return fileReport(name, pagesReport(await upload<PageReport[]>(address, file)))
  } catch (error) {
    return fileReport(name, notRead(messageOf(error)))
  }
}

const zipReport = (name: string, { files, others }: ZipReport): Child => [
  files.map(one =>
    fileReport(one.name, one.error ? notRead(one.error) : pagesReport(one.pages ?? [])),
  ),
  !files.length && fileReport(name, notRead('it has no PDF, PNG or JPEG file in it')),
  passedOver(others),
]

const fileReport = (name: string, ...found: Child[]): HTMLElement =>
  h('div', { class: 'read' }, h('strong', {}, name), ...found)

const notRead = (error: string): Child =>
  h('div', { class: 'error' }, `This file was not read: ${error}`)

function passedOver(count: number): Child {
  if (!count) return null
  const files = counted(count, 'file of another kind was', 'files of other kinds were')
  return h('div', { class: 'quiet' }, `${files} passed over.`)
}

function pagesReport(pages: PageReport[]): Child {
  const read = pages.filter(page => !page.error && !page.blank)
  const blank = pages.filter(page => page.blank).length
  const failed = pages.filter(page => page.error)
  return [
    read.length ? pagesRead(read, blank) : onlyBlank(blank),
    failed.map(({ page, error }) =>
      h('div', { class: 'error' }, `Page ${page} was not read: ${error}`),
    ),
  ]
}

function pagesRead(read: PageReport[], blank: number): Child {
  const pages = counted(read.length, 'page', 'pages')
  return h(
    'details',
    {},
    h('summary', { class: 'good' }, `${pages} read${blank ? `, ${blank} blank` : ''}`),
    read.map(({ page, paper }) => h('div', { class: 'quiet' }, `Page ${page}: paper ${paper}`)),
  )
}

const onlyBlank = (blank: number): Child =>
  blank > 0 && h('div', { class: 'quiet' }, counted(blank, 'blank page', 'blank pages'))
