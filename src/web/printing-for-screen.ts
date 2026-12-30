/** A printing as its screens show it. */
import { gradePrinting, type PaperGrade } from '../grades/grade-paper'
import { loadResults, type PaperRecord } from '../grades/results'
import { loadRoster } from '../names/roster'
import { nameSuggestions } from '../names/suggestions'
import type { Box } from '../paper/measurements'
import {
  answerBoxOf,
  existingPrintings,
  nameBoxOf,
  paperOf,
  type PrintingPaper,
} from '../printing/record'
import { messageOf, refuse } from '../shared/errors'
import { fingerprintOf } from '../shared/fingerprint'
import { exists } from '../storage/data-folder'
import { cropName, NAME_CROP, PRINTING_FILES, printingPath } from '../storage/paths'

/** Each printing's progress, newest first. A printing's folder that has no record in it is one
 * being made at this moment, or one that was never made, and is not listed. */
export async function listPrintings(data: string): Promise<PrintingProgress[]> {
  const codes = await existingPrintings(data)
  const listed = await Promise.all(codes.map(code => progressOf(data, code)))
  return listed.flat().sort((one, other) => other.createdAt.localeCompare(one.createdAt))
}

const isMade = (data: string, code: string) =>
  exists(data, ...printingPath(code, PRINTING_FILES.record))

/** How far a printing is. */
export interface PrintingProgress {
  code: string
  title: string
  createdAt: string
  papers: number
  /** How many papers have a page scanned. */
  scanned: number
  /** How many of those still lack one, whose answers have no grade yet. */
  partly: number
  /** How many scanned answers wait for the instructor to say what is written. */
  open: number
  /** Why it cannot be read, when it cannot. */
  error?: string
}

async function progressOf(data: string, code: string): Promise<PrintingProgress[]> {
  try {
    if (!(await isMade(data, code))) return []
    const { printing, papers } = await gradePrinting(data, code)
    const scanned = papers.filter(paper => paper.scanned)
    const answers = scanned.flatMap(paper => paper.answers)
    return [
      {
        code,
        title: printing.title,
        createdAt: printing.createdAt,
        papers: papers.length,
        scanned: scanned.length,
        partly: scanned.filter(paper => paper.unscanned.length).length,
        open: answers.filter(answer => answer.status === 'check').length,
      },
    ]
  } catch (error) {
    const nothing = { title: '', createdAt: '', papers: 0, scanned: 0, partly: 0, open: 0 }
    return [{ code, ...nothing, error: messageOf(error) }]
  }
}

/** A printing as its own screen shows it: its papers with their answers, the names of their
 * pictures and the scans those are of, the roster, and what was read of the names. The page keeps
 * the fingerprint to tell whether a screen it read earlier still shows the printing as it is. */
export async function printingForScreen(data: string, code: string) {
  const { printing, papers } = await gradePrinting(data, code)
  const results = await loadResults(data, code)
  const shown = papers.map(paper =>
    paperForScreen(paper, paperOf(printing, paper.number)!, results.papers[String(paper.number)]),
  )
  return {
    printing: { code, title: printing.title },
    roster: await loadRoster(data),
    names: await nameSuggestions(data, code),
    namePicture: NAME_CROP,
    papers: shown,
    // It stands for the papers as shown and the results whole, which name the scan each page was
    // last read from: a page scanned again with the same readings is a change. The list of names is
    // no part of it, so a name added to the list is no change to the printing.
    fingerprint: fingerprintOf(JSON.stringify([shown, results])),
  }
}

export type PrintingForScreen = Awaited<ReturnType<typeof printingForScreen>>

function paperForScreen(grade: PaperGrade, paper: PrintingPaper, record?: PaperRecord) {
  // The scan a box was last read from, when its page has been scanned: its picture is of that scan.
  const scanOf = (box: Box | undefined) => record?.pages[String(box?.page)]?.scan ?? null
  const nameScan = scanOf(nameBoxOf(paper))
  const guess = record?.nameGuess
  return {
    ...grade,
    // What was read of the name box as it is now scanned, whether or not the paper has a name
    // since.
    nameRead: guess && guess.scan === nameScan ? guess.text : null,
    nameScan,
    answers: grade.answers.map(answer => ({
      ...answer,
      picture: cropName(answer.key),
      scan: scanOf(answerBoxOf(paper, answer.key)),
    })),
  }
}

/** Refuses a change sent from a screen that no longer shows its printing as it is. */
export async function requireUnchanged(
  data: string,
  code: string,
  fingerprint: unknown,
): Promise<void> {
  if (typeof fingerprint !== 'string') refuse('say the fingerprint of the printing the screen read')
  if ((await printingForScreen(data, code)).fingerprint !== fingerprint) {
    refuse(
      'this printing has changed since this screen was read: a paper of it was scanned, or something was said of one elsewhere',
      409,
    )
  }
}

export async function requirePrinting(data: string, code: string): Promise<void> {
  if (!(await isMade(data, code))) refuse(`there is no printing ${code} in the data folder`, 404)
}
