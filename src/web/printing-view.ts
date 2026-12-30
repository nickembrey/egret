/** A printing as its screens show it. */
import { createHash } from 'node:crypto'
import { gradePrinting } from '../grades/grade-paper'
import { cropName, loadResults, NAME_CROP } from '../grades/results'
import { loadRoster } from '../names/roster'
import { nameSuggestions } from '../names/suggestions'
import type { Box } from '../paper/measurements'
import {
  answerBoxOf,
  existingPrintings,
  nameBoxOf,
  paperOf,
  PRINTING_CODE,
} from '../printing/record'
import { messageOf, refuse } from '../shared/errors'
import { exists } from '../storage/data-folder'
import { PRINTING_FILES, printingPath } from '../storage/paths'

/** Each printing's progress, newest first. One that cannot be read is listed with the reason. A
 * printing's folder that has no record in it is one being made at this moment, or one that was
 * never made, and is not listed. */
export async function listPrintings(data: string) {
  const listed = await Promise.all(
    (await existingPrintings(data)).map(async code => {
      try {
        if (!(await exists(data, ...printingPath(code, PRINTING_FILES.record)))) return []
        const { printing, papers } = await gradePrinting(data, code)
        const scanned = papers.filter(paper => paper.scanned)
        // `scanned` papers have a page scanned, and `partly` of them still lack one, whose answers
        // have no grade yet. `open` counts the scanned answers that wait for the instructor to say
        // what is written.
        return [
          {
            code,
            title: printing.title,
            createdAt: printing.createdAt,
            papers: papers.length,
            scanned: scanned.length,
            partly: scanned.filter(paper => paper.unscanned.length).length,
            open: scanned.reduce(
              (sum, paper) =>
                sum + paper.answers.filter(answer => answer.status === 'check').length,
              0,
            ),
          },
        ]
      } catch (error) {
        return [
          {
            code,
            title: '',
            createdAt: '',
            papers: 0,
            scanned: 0,
            partly: 0,
            open: 0,
            error: messageOf(error),
          },
        ]
      }
    }),
  )
  return listed.flat().sort((one, other) => other.createdAt.localeCompare(one.createdAt))
}

/** A printing as its screen shows it: its papers with their answers, pictures' names and scans, the
 * roster, the names' state, and the `state` of the printing. */
export async function printingForScreen(data: string, code: string) {
  const { printing, papers } = await gradePrinting(data, code)
  const results = await loadResults(data, code)
  // The scan a box of a paper was last read from, when its page has been scanned: its pictures are
  // of that scan.
  const scanOf = (number: number, box: Box | undefined) =>
    results.papers[String(number)]?.pages[String(box?.page)]?.scan ?? null
  const nameScan = (number: number) => scanOf(number, nameBoxOf(paperOf(printing, number)!))
  // What was read of a paper's name box as it is now scanned, whether or not the paper has a name
  // since.
  const nameRead = (number: number) => {
    const guess = results.papers[String(number)]?.nameGuess
    return guess && guess.scan === nameScan(number) ? guess.text : null
  }
  // Each answer comes with the name its picture is kept by and the scan that picture is of, and
  // each paper with its name box's. `state` stands for the printing as this answer shows it and its
  // results whole, which name the scan each page was last read from. The page keeps it to tell
  // whether a screen it read earlier still shows the printing as it is, a page scanned again with
  // the same readings included.
  const shown = papers.map(paper => ({
    ...paper,
    nameRead: nameRead(paper.number),
    nameScan: nameScan(paper.number),
    answers: paper.answers.map(answer => ({
      ...answer,
      picture: cropName(answer.key),
      scan: scanOf(paper.number, answerBoxOf(paperOf(printing, paper.number)!, answer.key)),
    })),
  }))
  // The state is of the printing alone: its papers as shown and its results. The list of names is
  // no part of it, so a name added to the list is no change to the printing.
  return {
    printing: { code, title: printing.title },
    roster: await loadRoster(data),
    names: await nameSuggestions(data, code),
    namePicture: NAME_CROP,
    papers: shown,
    state: createHash('sha256')
      .update(JSON.stringify([shown, results]))
      .digest('hex'),
  }
}

/** Refuses a change sent from a screen that no longer shows its printing as it is. */
export async function requireSameState(data: string, code: string, state: unknown): Promise<void> {
  if (typeof state !== 'string') refuse('say the state of the printing the screen read')
  if ((await printingForScreen(data, code)).state !== state) {
    refuse(
      'this printing has changed since this screen was read: a paper of it was scanned, or something was said of one elsewhere',
      409,
    )
  }
}

/** A printing's code as an address names it, when that printing is in the data folder. */
export async function printingInAddress(
  data: string,
  code: string | undefined,
): Promise<string | null> {
  if (!PRINTING_CODE.test(code ?? '')) return null
  if (!(await exists(data, ...printingPath(code!, PRINTING_FILES.record)))) {
    refuse(`there is no printing ${code} in the data folder`, 404)
  }
  return code!
}
