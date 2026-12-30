/** What is asked of scanned files and of the names on them. */
import { basename } from 'node:path'
import { namesReport, readNames } from '../../names/read-names'
import { existingPrintings } from '../../printing/record'
import { type PageReport, readScan } from '../../scan/read-scan'
import { scansIn } from '../../scan/scans-in-zip'
import { messageOf, refuse } from '../../shared/errors'
import { type Asked, sentObject } from '../asked'
import { answerChange } from '../change'
import { LARGEST_UPLOAD } from '../http'
import { type PrintingForScreen, printingForScreen, requireUnchanged } from '../printing-for-screen'

/** Reads a scanned file as the read command does, names left unread. */
export async function readOne({ data, request, url }: Asked) {
  const name = url.searchParams.get('name') ?? 'scan'
  if (name.length > 150) {
    refuse("the scanned file's name is too long to keep; give it a name of at most 150 characters")
  }
  const scan = await request.body(LARGEST_UPLOAD)
  return answerChange(() => readScan(data, scan, name))
}

/** What came of each scanned file in a zip file, and how many other files it has. */
export interface ZipReport {
  files: { name: string; pages?: PageReport[]; error?: string }[]
  others: number
}

/** Reads each scanned file in a zip file as one sent by itself is read. One that cannot be read is
 * said in its place. */
export async function readZip({ data, request }: Asked) {
  const { scans, others } = scansIn(await request.body(LARGEST_UPLOAD))
  return answerChange(async () => {
    const files: ZipReport['files'] = []
    for (const { name, bytes } of scans) {
      try {
        files.push({ name, pages: await readScan(data, bytes, basename(name).slice(-150)) })
      } catch (error) {
        files.push({ name, error: messageOf(error) })
      }
    }
    return { files, others }
  })
}

/** What came of reading names, in lines to show, and the printing as it then is. */
export interface NamesReport {
  lines: string[]
  view: PrintingForScreen
}

/** Reads the name boxes of the printings named that have no name yet, as the read command does. A
 * name read is a suggestion; when the reader does not load, the answer says why. A printing's
 * screen asks for its own names with the fingerprint of what it read, and is answered with the
 * printing as it then is. */
export async function readNamesOn(asked: Asked) {
  const { data, loadReader } = asked
  const { printings, fingerprint, ...more } = await sentObject(asked)
  const known = await existingPrintings(data)
  const named = (code: unknown): code is string => typeof code === 'string' && known.includes(code)
  if (
    Object.keys(more).length ||
    !Array.isArray(printings) ||
    !printings.length ||
    !printings.every(named)
  ) {
    return refuse('name the printings whose names to read')
  }
  const forScreen = fingerprint !== undefined
  if (forScreen && printings.length !== 1) refuse('a fingerprint is of one printing')
  return answerChange(async () => {
    if (forScreen) await requireUnchanged(data, printings[0]!, fingerprint)
    const outcome = await readNames(data, printings, loadReader)
    const answer = { ...outcome, lines: namesReport(outcome) }
    return forScreen ? { ...answer, view: await printingForScreen(data, printings[0]!) } : answer
  })
}
