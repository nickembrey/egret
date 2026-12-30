/** The name boxes of the papers that have no name yet. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadResults, type PaperRecord } from '../grades/results'
import type { Rect } from '../paper/measurements'
import { loadPrinting, nameBoxOf, paperLabel } from '../printing/record'
import { locatePage } from '../scan/find-page'
import { scannedPages } from '../scan/open-scan'
import type { Gray } from '../scan/pixels'
import { cutPicture } from '../scan/projection'
import { NAME_SCALE } from '../scan/read-boxes'
import { messageOf } from '../shared/errors'
import { scanPath } from '../storage/paths'

type NameGuess = NonNullable<PaperRecord['nameGuess']>

export interface UnnamedPaper {
  code: string
  paper: number
  page: string
  scan: string
  box: Rect
  guess?: NameGuess
}

/** The scanned papers that have no name yet, each with what was read from its name box as now
 * scanned, if it has been read. */
export async function papersWithoutName(
  data: string,
  codes: string[],
): Promise<{ papers: UnnamedPaper[]; unscanned: string[] }> {
  const found: UnnamedPaper[] = []
  const unscanned: string[] = []
  for (const code of codes) {
    const { printing } = await loadPrinting(data, code)
    const results = await loadResults(data, code)
    for (const paper of printing.papers) {
      const record = results.papers[String(paper.number)]
      const box = nameBoxOf(paper)
      const scan = box && record?.pages[String(box.page)]?.scan
      // A paper with some page scanned but not the one with its name box cannot have its name read,
      // and is said.
      if (box && record && !record.name && !scan && Object.keys(record.pages).length) {
        unscanned.push(
          `${paperLabel(code, paper.number)}: page ${box.page}, which has its name box, has not been scanned`,
        )
      }
      if (!record || !scan || record.name) continue
      found.push({
        code,
        paper: paper.number,
        page: String(box.page),
        scan,
        box: box.rect,
        ...(record.nameGuess?.scan === scan ? { guess: record.nameGuess } : {}),
      })
    }
  }
  return { papers: found, unscanned }
}

/** The name box of each of these papers, cut from the kept scan its record names: `scan` is the
 * kept file's name, `#`, and the page's place in it. The kept scan is never changed, so what is
 * read is of the scan it is said to be of, whatever has happened to the pictures since. One answer
 * per entry, in order: the picture, or why there is none. */
export async function nameBoxPictures(
  data: string,
  entries: readonly UnnamedPaper[],
): Promise<Array<Gray | Error>> {
  const found = new Map<UnnamedPaper, Gray | Error>()
  const files = new Map<string, UnnamedPaper[]>()
  for (const entry of entries) {
    const file = entry.scan.slice(0, entry.scan.lastIndexOf('#'))
    files.set(file, [...(files.get(file) ?? []), entry])
  }
  for (const [file, wanted] of files) {
    try {
      let number = 0
      for await (const scanned of scannedPages(await readFile(join(data, ...scanPath(file))))) {
        number++
        for (const entry of wanted.filter(candidate => candidate.scan === `${file}#${number}`)) {
          try {
            if ('unopened' in scanned) throw new Error(scanned.unopened)
            const located = locatePage(scanned.page)
            if (
              located.printing !== entry.code ||
              located.paper !== entry.paper ||
              String(located.page) !== entry.page
            ) {
              throw new Error('it is not the page the record says')
            }
            found.set(entry, cutPicture(scanned.page.gray, located.project, entry.box, NAME_SCALE))
          } catch (error) {
            found.set(
              entry,
              new Error(
                `page ${number} of the kept scan ${file} could not be read again: ${messageOf(error)}`,
              ),
            )
          }
        }
      }
    } catch (error) {
      for (const entry of wanted) {
        if (!found.has(entry)) {
          found.set(
            entry,
            new Error(`the kept scan ${file} could not be opened: ${messageOf(error)}`),
          )
        }
      }
    }
  }
  return entries.map(
    entry => found.get(entry) ?? new Error(`the kept scan ${entry.scan} has no such page`),
  )
}
