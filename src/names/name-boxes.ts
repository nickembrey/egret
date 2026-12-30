/** The name boxes of the papers that have no name yet. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadResults, type PaperRecord } from '../grades/results'
import type { Rect } from '../paper/measurements'
import { loadPrinting, nameBoxOf, paperLabel } from '../printing/record'
import { locatePage } from '../scan/find-page'
import { type ScanPage, scannedPages } from '../scan/open-scan'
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

/** The name box of each of these papers, cut from the kept scan its record names. The kept scan is
 * never changed, so what is read is of the scan it is said to be of, whatever has happened to the
 * pictures since. One answer per paper, in order: the picture, or why there is none. */
export async function nameBoxPictures(
  data: string,
  papers: readonly UnnamedPaper[],
): Promise<Array<Gray | Error>> {
  const found = new Map<UnnamedPaper, Gray | Error>()
  for (const file of new Set(papers.map(paper => keptPage(paper).file))) {
    const wanted = papers.filter(paper => keptPage(paper).file === file)
    await cutFromScan(data, file, wanted, found)
  }
  return papers.map(
    paper => found.get(paper) ?? new Error(`the kept scan ${paper.scan} has no such page`),
  )
}

/** A scan is named by its kept file, `#`, and the page's place in it. */
function keptPage({ scan }: UnnamedPaper): { file: string; number: string } {
  const end = scan.lastIndexOf('#')
  return { file: scan.slice(0, end), number: scan.slice(end + 1) }
}

/** Finds the pictures of the papers `wanted` in one kept file. */
async function cutFromScan(
  data: string,
  file: string,
  wanted: UnnamedPaper[],
  found: Map<UnnamedPaper, Gray | Error>,
): Promise<void> {
  let number = 0
  try {
    for await (const scanned of scannedPages(await readFile(join(data, ...scanPath(file))))) {
      number++
      for (const paper of wanted.filter(one => keptPage(one).number === String(number))) {
        try {
          if ('unopened' in scanned) throw new Error(scanned.unopened)
          found.set(paper, cutNameBox(scanned.page, paper))
        } catch (error) {
          const why = `page ${number} of the kept scan ${file} could not be read again`
          found.set(paper, new Error(`${why}: ${messageOf(error)}`))
        }
      }
    }
  } catch (error) {
    const why = new Error(`the kept scan ${file} could not be opened: ${messageOf(error)}`)
    for (const paper of wanted) if (!found.has(paper)) found.set(paper, why)
  }
}

function cutNameBox(scan: ScanPage, { code, paper, page, box }: UnnamedPaper): Gray {
  const located = locatePage(scan)
  if (located.printing !== code || located.paper !== paper || String(located.page) !== page) {
    throw new Error('it is not the page the record says')
  }
  return cutPicture(scan.gray, located.project, box, NAME_SCALE)
}
