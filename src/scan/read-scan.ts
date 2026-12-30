/** Takes in a scanned file: reads its pages, and records what they say in their printings' results.
 */
import { writeFile } from 'node:fs/promises'
import { changeResults, cropName, NAME_CROP, recordOf, type Results } from '../grades/results'
import { BOTTOM, type Box, LEFT, RIGHT } from '../paper/measurements'
import type { HistoryEvent } from '../printing/history'
import { loadPrinting, paperLabel, paperOf, type Printing } from '../printing/record'
import { isNotThere, messageOf } from '../shared/errors'
import { inTurn } from '../shared/queue'
import { safePath } from '../storage/data-folder'
import { picturePath, scanPath } from '../storage/paths'
import { readRow, ROW_MARGIN } from './cells'
import { locatePage } from './find-page'
import { inkLevel, traceLevel } from './ink'
import { pngFrom, scannedPages } from './open-scan'
import { findMarks, type Gray } from './pixels'
import { cutPicture } from './projection'
import type { Reading } from './reading'
import { readTickBoxes } from './tick-boxes'

/** The name box is cut from a scan at this many samples a point. */
export const NAME_SCALE = 3

/** One page of a scanned file: the paper it was read as and that paper's printing, or `blank` for
 * an empty page passed over, or why it was not read. */
export interface PageReport {
  page: number
  paper?: string
  printing?: string
  blank?: true
  error?: string
}

/** Whether a page has nothing on it: no mark, down to the faintest the reader sees, as much as
 * three points across. Specks smaller than that are dust; anything larger may be writing. */
function isBlankPage(page: Gray, level: number): boolean {
  const trace = traceLevel(level)
  const size = (3 * Math.min(page.width, page.height)) / 612
  return !findMarks(page, value => value <= trace).some(
    blob => Math.max(blob.right - blob.left, blob.bottom - blob.top) + 1 >= size,
  )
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
  return inTurn(`scans ${data}`, () => readOneScan(data, file, name, now))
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

async function readOneScan(
  data: string,
  file: Uint8Array,
  name: string,
  now: Date,
): Promise<PageReport[]> {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_')
  const kept = await keepScanFile(data, stamp, safe, file)
  // What each page read is applied to its printing's results in one step at the end, so nothing
  // saved meanwhile is lost.
  const printings = new Map<
    string,
    { printing: Printing; changes: ((results: Results) => HistoryEvent)[] }
  >()
  const report: PageReport[] = []
  let number = 0
  const pages = scannedPages(file)
  const seen = new Set<string>()
  for (;;) {
    // A file that cannot be opened at all is reported as its first page.
    const next = await pages.next().catch((error: unknown) => {
      report.push({
        page: number + 1,
        error: `${name} is not a PDF, PNG or JPEG that can be opened here: ${messageOf(error)}`,
      })
      return null
    })
    if (!next || next.done) break
    number++
    // A page of it that cannot be opened is reported. The pages the file still shows after it are
    // read, but a PDF damaged there can hide its later pages altogether, so the report says they
    // may not have been seen.
    if ('unopened' in next.value) {
      report.push({
        page: number,
        error: `the page could not be opened, and pages after it in ${name} may not have been seen; scan them again: ${next.value.unopened}`,
      })
      continue
    }
    const scan = next.value.page
    const level = inkLevel(scan.gray)
    try {
      const located = locatePage(scan)
      if (!printings.has(located.printing)) {
        const { printing } = await loadPrinting(data, located.printing).catch((error: unknown) => {
          if (isNotThere(error)) {
            throw new Error(
              `the page belongs to printing ${located.printing}, which is not in this data folder`,
            )
          }
          throw error
        })
        printings.set(located.printing, { printing, changes: [] })
      }
      const { printing, changes } = printings.get(located.printing)!
      const paper = paperOf(printing, located.paper)
      if (!paper || located.page > paper.layout.pages) {
        throw new Error(
          `printing ${located.printing} has no paper ${located.paper} page ${located.page}`,
        )
      }
      const boxes = new Map<string, Box[]>()
      const readings: Record<string, Reading> = {}
      // The name box is kept apart from the questions, whatever a question is called.
      for (const box of paper.layout.boxes) {
        if (box.page === located.page && box.kind !== 'name') {
          boxes.set(box.key, [...(boxes.get(box.key) ?? []), box])
        }
      }
      const nameBox = paper.layout.boxes.find(
        box => box.page === located.page && box.kind === 'name',
      )
      if (nameBox) {
        await writeFile(
          await safePath(data, ...picturePath(printing.code, paper.number, NAME_CROP)),
          pngFrom(cutPicture(scan.gray, located.project, nameBox.rect, NAME_SCALE)),
        )
      }
      for (const [key, group] of boxes) {
        const first = group[0]!
        let picture: Gray
        let reading: Reading
        if (first.kind === 'choice') {
          reading = readTickBoxes(
            scan.gray,
            located.project,
            group.map(box => box.rect),
            level,
          )
          // The picture takes in the choices printed beside the boxes, across the page's text and
          // down to the next answer box on the page (or the end of its text), so a long choice or
          // one that runs on to another line is in it whole.
          const top = first.rect[1] - 4
          const end = group.at(-1)!.rect[1] + group.at(-1)!.rect[3]
          const below = paper.layout.boxes
            .filter(box => box.page === located.page && box.kind !== 'name' && box.rect[1] > end)
            .map(box => box.rect[1])
          const bottom = below.length ? Math.max(end + 4, Math.min(...below) - 2) : BOTTOM + 4
          picture = cutPicture(
            scan.gray,
            located.project,
            [LEFT - 4, top, RIGHT - LEFT + 8, bottom - top],
            2,
          )
        } else {
          const last = group.at(-1)!.rect
          // The picture takes in the margin around the row that the reader looks at too (read.ts),
          // so a mark that makes the number wait is in it.
          picture = cutPicture(
            scan.gray,
            located.project,
            [
              first.rect[0] - ROW_MARGIN,
              first.rect[1] - ROW_MARGIN,
              last[0] + last[2] - first.rect[0] + 2 * ROW_MARGIN,
              first.rect[3] + 2 * ROW_MARGIN,
            ],
            3,
          )
          reading = readRow(
            scan.gray,
            located.project,
            group.map(box => box.rect),
            level,
          )
        }
        await writeFile(
          await safePath(data, ...picturePath(printing.code, paper.number, cropName(key))),
          pngFrom(picture),
        )
        readings[key] = reading
      }
      const page = {
        scan: `${kept}#${number}`,
        readAt: new Date().toISOString(),
        marksFound: located.marksFound,
      }
      const keys = [...boxes.keys()]
      // A page scanned again is graded by its new readings; the history keeps the earlier ones.
      changes.push(results => {
        const record = recordOf(results, paper.number)
        for (const key of keys) {
          record.answers[key] = { ...record.answers[key], reading: readings[key]! }
        }
        record.pages[String(located.page)] = page
        return {
          event: 'page-read',
          paper: paper.number,
          page: located.page,
          scan: page.scan,
          readAt: page.readAt,
          readings,
        }
      })
      // The same page twice in one file is two sheets with one code: both are said, and the later
      // reading stands.
      const sheet = `${paperLabel(printing.code, paper.number)} page ${located.page}`
      report.push({
        page: number,
        printing: printing.code,
        paper: seen.has(sheet)
          ? `${sheet}, a second time in this file: this reading replaces the earlier one`
          : sheet,
      })
      seen.add(sheet)
    } catch (error) {
      // The empty back of a sheet is not a page that failed: a page with no code on it and no mark
      // of any size.
      if (
        error instanceof Error &&
        /^no page code found/.test(error.message) &&
        isBlankPage(scan.gray, level)
      ) {
        report.push({ page: number, paper: 'blank page, passed over', blank: true })
        continue
      }
      await keepScanFile(data, stamp, `${safe}.unread-${number}.png`, pngFrom(scan.gray))
      report.push({ page: number, error: messageOf(error) })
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
