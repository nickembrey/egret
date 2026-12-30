import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { namesReport, readNames } from '../names/read-names'
import type { NameReader } from '../names/reader'
import { readScan } from '../scan/read-scan'
import { scansIn } from '../scan/scans-in-zip'
import { messageOf } from '../shared/errors'
import { plural } from '../shared/wording'

/** What a command says: `out` on standard output, `problems` on standard error; any problem fails
 * the command. */
interface Said {
  out: string[]
  problems: string[]
}

/** The `read` command: reads each scanned file, and each in a zip file, and says which paper each
 * page is, then, unless `names` is false, reads the names written on the papers of the printings
 * just scanned that have none yet. A name read is a suggestion; only the instructor sets a paper's
 * name. `load` stands in for the name reader in the tests. */
export async function readFiles(
  data: string,
  files: readonly string[],
  options: { names: boolean; load?: () => Promise<NameReader> },
): Promise<Said> {
  const out: string[] = []
  const problems: string[] = []
  const printings = new Set<string>()
  let unread = 0
  let blank = 0
  const read = async (bytes: Uint8Array, name: string) => {
    for (const page of await readScan(data, bytes, basename(name))) {
      if (page.error) unread++
      else if (page.blank) blank++
      if (page.printing) printings.add(page.printing)
      out.push(`${name} page ${page.page}: ${page.paper ?? `NOT READ: ${page.error}`}`)
    }
  }
  for (const file of files) {
    // A file that cannot be opened from the disk is said and counted, and the files after it are
    // still read.
    const bytes = await readFile(resolve(file)).catch((error: Error) => error)
    if (bytes instanceof Error) {
      unread++
      out.push(`${basename(file)}: NOT READ: ${bytes.message}`)
      continue
    }
    if (!/\.zip$/i.test(file)) {
      await read(bytes, basename(file))
      continue
    }
    try {
      const { scans, others } = scansIn(bytes)
      for (const scan of scans) await read(scan.bytes, scan.name)
      out.push(
        `${basename(file)}: ${scans.length} scanned ${plural(scans.length, 'file', 'files')}${others ? `, and ${others} of another kind passed over` : ''}`,
      )
    } catch (error) {
      unread++
      out.push(`${basename(file)}: NOT READ: ${messageOf(error)}`)
    }
  }
  // The scans are recorded by now. Whatever goes wrong reading names is said beside them and fails
  // the command; it does not undo them or hide the lines below.
  if (options.names && printings.size) {
    try {
      const outcome = await readNames(data, [...printings], options.load)
      out.push(...namesReport(outcome))
      // Names asked for and not read fail the command, as a page not read does: the reader not
      // loading, a box not read, or a paper whose page with the name box has not been scanned.
      const unread =
        outcome.problems.length +
        outcome.unscanned.length +
        (outcome.unavailable ? outcome.waiting : 0)
      if (unread) {
        problems.push(
          `${unread} ${plural(unread, 'name was', 'names were')} not read; --no-names reads scans without them`,
        )
      }
    } catch (error) {
      problems.push(`the names were not read: ${messageOf(error)}`)
    }
  }
  // A page passed over as blank is counted, so that it can be checked against the sheets scanned.
  if (blank) out.push(`${blank} blank ${plural(blank, 'page', 'pages')} passed over`)
  // A page that was not read is said on the page's line and by the command's result.
  if (unread) {
    problems.push(`${unread} ${plural(unread, 'page or file was', 'pages or files were')} not read`)
  }
  return { out, problems }
}
