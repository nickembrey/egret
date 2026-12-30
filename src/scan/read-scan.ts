/** Takes in a scanned file: reads its pages, and records what they say in their printings' results.
 */
import { writeFile } from 'node:fs/promises'
import { changeResults, recordOf, type Results } from '../grades/results'
import { PAGE } from '../paper/measurements'
import type { HistoryEvent } from '../printing/history'
import {
  loadPrinting,
  paperLabel,
  paperOf,
  type Printing,
  type PrintingPaper,
} from '../printing/record'
import { isNotThere, messageOf } from '../shared/errors'
import { inTurn } from '../shared/queue'
import { safePath } from '../storage/data-folder'
import { cropName, NAME_CROP, picturePath, scanPath } from '../storage/paths'
import { locatePage, NoPageCode } from './find-page'
import { inkLevel, traceLevel } from './ink'
import { findMarks, longestSide } from './marks'
import { pngFrom, type ScanPage, scannedPages } from './open-scan'
import type { Gray } from './pixels'
import { cutPicture, type Projection } from './projection'
import { NAME_SCALE, readAnswers } from './read-boxes'
import type { Reading } from './reading'

/** One page of a scanned file: the paper it was read as and that paper's printing, or `blank` for
 * an empty page passed over, or why it was not read. */
export interface PageReport {
  page: number
  paper?: string
  printing?: string
  blank?: true
  error?: string
}

/** Reads one scanned file: finds each page's paper, reads its answer boxes and
 * keeps a picture of every box for the instructor. A page that cannot be
 * placed is reported with the reason and changes nothing. */
export function readScan(
  data: string,
  file: Uint8Array,
  name: string,
  now = new Date(),
): Promise<PageReport[]> {
  // Scans given to one data folder are read one after another, so two of the same page never mix
  // one's pictures with the other's readings.
  return inTurn(`scans ${data}`, () => readPages(data, file, name, now))
}

/** A printing that pages of the file are of. What each page read is applied to its results in one
 * step at the end, so nothing saved meanwhile is lost. */
interface ScannedPrinting {
  printing: Printing
  changes: Array<(results: Results) => HistoryEvent>
}

async function readPages(
  data: string,
  file: Uint8Array,
  name: string,
  now: Date,
): Promise<PageReport[]> {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const safeName = name.replace(/[^A-Za-z0-9._-]/g, '_')
  const kept = await keepScanFile(data, stamp, safeName, file)
  const printings = new Map<string, ScannedPrinting>()
  const report: PageReport[] = []
  for await (const opened of openPages(file, name)) {
    const page = report.length + 1
    if ('error' in opened) {
      report.push({ page, error: opened.error })
      continue
    }
    const { scan } = opened
    try {
      const sheet = await placeSheet(data, scan, printings)
      const readings = await readSheet(data, scan.gray, sheet)
      const { code } = sheet.printing
      printings.get(code)!.changes.push(pageRead(sheet, `${kept}#${page}`, readings))
      report.push({ page, printing: code, paper: describeSheet(sheet, report) })
    } catch (error) {
      if (error instanceof NoPageCode && isBlankPage(scan.gray)) {
        report.push({ page, paper: 'blank page, passed over', blank: true })
        continue
      }
      await keepScanFile(data, stamp, `${safeName}.unread-${page}.png`, pngFrom(scan.gray))
      report.push({ page, error: messageOf(error) })
    }
  }
  for (const [code, { changes }] of printings) {
    await changeResults(data, code, results => ({
      events: changes.map(change => change(results)),
      value: undefined,
    }))
  }
  return report
}

/** Keeps a file in the folder's `scans` under a name nothing there has yet, never writing over what
 * is kept, and returns the name. */
async function keepScanFile(
  data: string,
  stamp: string,
  name: string,
  bytes: Uint8Array,
): Promise<string> {
  for (let again = 1; ; again++) {
    const kept = again === 1 ? `${stamp}-${name}` : `${stamp}-${again}-${name}`
    try {
      await writeFile(await safePath(data, ...scanPath(kept)), bytes, { flag: 'wx' })
      return kept
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** The pages of a file. A file that cannot be opened at all is reported as its first page. The
 * pages a PDF still shows after one that cannot be opened are read, but a PDF damaged there can
 * hide its later pages altogether, so the report says they may not have been seen. */
async function* openPages(
  file: Uint8Array,
  name: string,
): AsyncGenerator<{ scan: ScanPage } | { error: string }> {
  try {
    for await (const scanned of scannedPages(file)) {
      if ('page' in scanned) {
        yield { scan: scanned.page }
      } else {
        yield {
          error: `the page could not be opened, and pages after it in ${name} may not have been seen; scan them again: ${scanned.unopened}`,
        }
      }
    }
  } catch (error) {
    yield {
      error: `${name} is not a PDF, PNG or JPEG that can be opened here: ${messageOf(error)}`,
    }
  }
}

/** A scanned page of a paper, and how it lies on the scan. */
interface Sheet {
  printing: Printing
  paper: PrintingPaper
  page: number
  project: Projection
  marksFound: number
}

/** Finds the paper a page is of. Its printing is noted in `printings`, and loaded once. */
async function placeSheet(
  data: string,
  scan: ScanPage,
  printings: Map<string, ScannedPrinting>,
): Promise<Sheet> {
  const { printing: code, paper: number, page, project, marksFound } = locatePage(scan)
  if (!printings.has(code)) {
    printings.set(code, { printing: await loadScannedPrinting(data, code), changes: [] })
  }
  const { printing } = printings.get(code)!
  const paper = paperOf(printing, number)
  if (!paper || page > paper.layout.pages) {
    throw new Error(`printing ${code} has no paper ${number} page ${page}`)
  }
  return { printing, paper, page, project, marksFound }
}

async function loadScannedPrinting(data: string, code: string): Promise<Printing> {
  try {
    return (await loadPrinting(data, code)).printing
  } catch (error) {
    if (!isNotThere(error)) throw error
    throw new Error(`the page belongs to printing ${code}, which is not in this data folder`)
  }
}

/** Reads a sheet's boxes, and keeps the picture of each. */
async function readSheet(
  data: string,
  gray: Gray,
  { printing, paper, page, project }: Sheet,
): Promise<Record<string, Reading>> {
  const keepPicture = async (file: string, picture: Gray) =>
    writeFile(
      await safePath(data, ...picturePath(printing.code, paper.number, file)),
      pngFrom(picture),
    )
  const boxes = paper.layout.boxes.filter(box => box.page === page)
  const nameBox = boxes.find(box => box.kind === 'name')
  if (nameBox) {
    await keepPicture(NAME_CROP, cutPicture(gray, project, nameBox.rect, NAME_SCALE))
  }
  const readings: Record<string, Reading> = {}
  for (const { key, reading, picture } of readAnswers(gray, project, boxes)) {
    await keepPicture(cropName(key), picture)
    readings[key] = reading
  }
  return readings
}

/** Puts a page's readings in the results. A page scanned again is graded by its new readings; the
 * history keeps the earlier ones. */
function pageRead(
  { paper, page, marksFound }: Sheet,
  scan: string,
  readings: Record<string, Reading>,
): (results: Results) => HistoryEvent {
  const readAt = new Date().toISOString()
  return results => {
    const record = recordOf(results, paper.number)
    for (const [key, reading] of Object.entries(readings)) {
      record.answers[key] = { ...record.answers[key], reading }
    }
    record.pages[String(page)] = { scan, readAt, marksFound }
    return { event: 'page-read', paper: paper.number, page, scan, readAt, readings }
  }
}

/** The same page twice in one file is two sheets with one code: both are said, and the later
 * reading stands. */
function describeSheet({ printing, paper, page }: Sheet, before: PageReport[]): string {
  const sheet = `${paperLabel(printing.code, paper.number)} page ${page}`
  return before.some(other => other.paper === sheet)
    ? `${sheet}, a second time in this file: this reading replaces the earlier one`
    : sheet
}

/** Whether a page has nothing on it, as the empty back of a sheet does: no mark, down to the
 * faintest the reader sees, as much as three points across. Specks smaller than that are dust;
 * anything larger may be writing. */
function isBlankPage(page: Gray): boolean {
  const trace = traceLevel(inkLevel(page))
  const threePoints = (3 * Math.min(page.width, page.height)) / PAGE.width
  return !findMarks(page, value => value <= trace).some(mark => longestSide(mark) >= threePoints)
}
