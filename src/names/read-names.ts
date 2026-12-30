/** Reads the names of papers that have none yet. */
import { changeResults } from '../grades/results'
import type { HistoryEvent } from '../printing/history'
import { paperLabel } from '../printing/record'
import { messageOf } from '../shared/errors'
import { plural } from '../shared/wording'
import { nameBoxPictures, papersWithoutName, type UnnamedPaper } from './name-boxes'
import { type NameReader, nameReader } from './reader'

/** `read` names were read just now, and `empty` name boxes were found to hold
 * nothing that can be read. `waiting` scanned papers still have no name and
 * no reading, and `unavailable` or `problems` say why. `unscanned` says, for
 * each paper with some page scanned but not the one with its name box, which
 * page is wanted. */
interface NamesOutcome {
  read: number
  empty: number
  waiting: number
  unscanned: string[]
  unavailable?: string
  problems: string[]
}

/** Reads the name box of every scanned paper of the printings `codes` that has no name yet, from
 * the scan that was kept, and stores what was read as a guess. A paper's name is never set here.
 * When the reader does not load, nothing changes and the outcome says why. */
export async function readNames(
  data: string,
  codes: readonly string[],
  load: () => Promise<NameReader> = nameReader,
): Promise<NamesOutcome> {
  const { papers, unscanned } = await papersWithoutName(data, [...new Set(codes)])
  const waiting = papers.filter(paper => !paper.guess)
  if (!waiting.length) return { read: 0, empty: 0, waiting: 0, unscanned, problems: [] }
  let reader: NameReader
  try {
    reader = await load()
  } catch (error) {
    return {
      read: 0,
      empty: 0,
      waiting: waiting.length,
      unscanned,
      unavailable: `the name reader did not load: ${messageOf(error)}`,
      problems: [],
    }
  }
  const texts = new Map<UnnamedPaper, { text: string; readAt: string }>()
  const problems: string[] = []
  const boxes = await nameBoxPictures(data, waiting)
  for (const [index, entry] of waiting.entries()) {
    try {
      const box = boxes[index]!
      if (box instanceof Error) throw box
      texts.set(entry, { text: await reader(box), readAt: new Date().toISOString() })
    } catch (error) {
      problems.push(`${paperLabel(entry.code, entry.paper)}: ${messageOf(error)}`)
    }
  }
  // Stored in one short step per printing, so a name typed meanwhile is not lost.
  let read = 0
  let empty = 0
  for (const code of new Set(waiting.map(entry => entry.code))) {
    const stored = await changeResults(data, code, results => {
      const events: HistoryEvent[] = []
      const counts = { read: 0, empty: 0 }
      for (const [entry, { text, readAt }] of texts) {
        const record = results.papers[String(entry.paper)]
        if (entry.code !== code || !record) continue
        // What was read of that scan is history whatever has happened since. It is the paper's
        // guess only while that scan is still its last: a page scanned again meanwhile is read
        // again, from its new picture.
        events.push({ event: 'name-read', paper: entry.paper, scan: entry.scan, readAt, text })
        if (record.pages[entry.page]?.scan !== entry.scan) continue
        record.nameGuess = { text, scan: entry.scan }
        counts[text ? 'read' : 'empty']++
      }
      return { events, value: counts }
    })
    read += stored.read
    empty += stored.empty
  }
  return { read, empty, waiting: waiting.length - read - empty, unscanned, problems }
}

/** What the read command says of an attempt to read names, a line each; nothing when there was
 * nothing to read. */
export function namesReport(outcome: NamesOutcome): string[] {
  return [
    ...(outcome.read
      ? [`names: ${outcome.read} read, as suggestions; a paper has a name once you set it`]
      : []),
    ...(outcome.empty
      ? [
          `names: ${outcome.empty} name ${plural(outcome.empty, 'box holds', 'boxes hold')} nothing that could be read`,
        ]
      : []),
    ...outcome.unscanned.map(paper => `names: ${paper}`),
    ...outcome.problems.map(problem => `names: NOT READ: ${problem}`),
    ...(outcome.unavailable
      ? [`names: NOT READ (${outcome.waiting}): ${outcome.unavailable}`]
      : []),
  ]
}
