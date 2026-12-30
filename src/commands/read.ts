/** The `read` command: reads scanned files, and the names on their papers. */
import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { namesReport, readNames } from '../names/read-names'
import type { NameReader } from '../names/reader'
import { type PageReport, readScan } from '../scan/read-scan'
import { scansIn } from '../scan/scans-in-zip'
import { messageOf } from '../shared/errors'
import { plural } from '../shared/wording'
import type { Command } from './command'

export const readCommand: Command = {
  name: 'read',
  usage: 'read <scan file>...',
  help: `\
  node dist/egret.mjs read <scan.pdf|png|jpg|zip>...
                                                  read scanned papers, say which paper each page is, and read the names written on them
        [--no-names]                              leave the names unread`,

  accepts: ({ words }) => words.length > 0,

  async run({ data, words, options }) {
    const { lines, problems } = await readFiles(data, words, { names: !options['no-names'] })
    for (const line of lines) console.log(line)
    for (const problem of problems) console.error(`egret: ${problem}`)
    if (problems.length) process.exitCode = 1
  },
}

/** What reading says: `lines` on standard output, and `problems` on standard error. Any problem
 * fails the command. */
interface Said {
  lines: string[]
  problems: string[]
}

/** Reads each scanned file, and each in a zip file, and says which paper each page is. Then, unless
 * `names` is false, reads the names written on the papers of the printings just scanned that have
 * none yet. `load` stands in for the name reader in the tests. */
export async function readFiles(
  data: string,
  files: readonly string[],
  options: { names: boolean; load?: () => Promise<NameReader> },
): Promise<Said> {
  const lines: string[] = []
  const problems: string[] = []
  const tally: Tally = { unread: 0, blank: 0, printings: new Set() }
  for (const file of files) lines.push(...(await readFileNamed(data, file, tally)))
  if (options.names && tally.printings.size) {
    const names = await readNamesOf(data, [...tally.printings], options.load)
    lines.push(...names.lines)
    problems.push(...names.problems)
  }
  const { blank, unread } = tally
  // A page passed over as blank is counted, so that it can be checked against the sheets scanned.
  if (blank) lines.push(`${blank} blank ${plural(blank, 'page', 'pages')} passed over`)
  if (unread) {
    problems.push(`${unread} ${plural(unread, 'page or file was', 'pages or files were')} not read`)
  }
  return { lines, problems }
}

/** What was met so far in all the files: pages and files not read, blank pages, and the printings
 * that the pages are of. */
interface Tally {
  unread: number
  blank: number
  printings: Set<string>
}

/** Reads one file. When it cannot be opened that is said and counted, and the files after it are
 * still read. */
async function readFileNamed(data: string, file: string, tally: Tally): Promise<string[]> {
  const name = basename(file)
  const notRead = (error: unknown) => {
    tally.unread++
    return `${name}: NOT READ: ${messageOf(error)}`
  }
  let bytes: Buffer
  try {
    bytes = await readFile(resolve(file))
  } catch (error) {
    return [notRead(error)]
  }
  if (!/\.zip$/i.test(file)) return pageLines(name, await readScan(data, bytes, name), tally)

  const lines: string[] = []
  try {
    const { scans, others } = scansIn(bytes)
    for (const scan of scans) {
      const pages = await readScan(data, scan.bytes, basename(scan.name))
      lines.push(...pageLines(scan.name, pages, tally))
    }
    const files = `${scans.length} scanned ${plural(scans.length, 'file', 'files')}`
    lines.push(`${name}: ${files}${others ? `, and ${others} of another kind passed over` : ''}`)
  } catch (error) {
    lines.push(notRead(error))
  }
  return lines
}

function pageLines(file: string, pages: PageReport[], tally: Tally): string[] {
  return pages.map(page => {
    if (page.error) tally.unread++
    else if (page.blank) tally.blank++
    if (page.printing) tally.printings.add(page.printing)
    return `${file} page ${page.page}: ${page.paper ?? `NOT READ: ${page.error}`}`
  })
}

/** The scans are recorded by now. Whatever goes wrong reading names is said beside them and fails
 * the command; it does not undo them. */
async function readNamesOf(
  data: string,
  printings: string[],
  load: (() => Promise<NameReader>) | undefined,
): Promise<Said> {
  try {
    const outcome = await readNames(data, printings, load)
    // Names asked for and not read fail the command, as a page not read does: the reader not
    // loading, a box not read, or a paper whose page with the name box has not been scanned.
    const unread =
      outcome.problems.length +
      outcome.unscanned.length +
      (outcome.unavailable ? outcome.waiting : 0)
    const problem = `${unread} ${plural(unread, 'name was', 'names were')} not read; --no-names reads scans without them`
    return { lines: namesReport(outcome), problems: unread ? [problem] : [] }
  } catch (error) {
    return { lines: [], problems: [`the names were not read: ${messageOf(error)}`] }
  }
}
