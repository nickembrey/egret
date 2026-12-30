/** Reads the names of papers that have none yet. */
import { changeResults, type Results } from '../grades/results'
import type { HistoryEvent } from '../printing/history'
import { paperLabel } from '../printing/record'
import { messageOf } from '../shared/errors'
import { plural } from '../shared/wording'
import { nameBoxPictures, papersWithoutName, type UnnamedPaper } from './name-boxes'
import { type NameReader, nameReader } from './reader'

interface NamesOutcome {
  /** How many names were read just now. */
  read: number
  /** How many name boxes were found to hold nothing that can be read. */
  empty: number
  /** How many scanned papers still have no name and no reading; `unavailable` or `problems` say
   * why. */
  waiting: number
  /** For each paper with some page scanned but not the one with its name box, which page is wanted.
   */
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
  const unread = papers.filter(paper => !paper.guess)
  const waiting = unread.length
  if (!waiting) return { read: 0, empty: 0, waiting, unscanned, problems: [] }
  let reader: NameReader
  try {
    reader = await load()
  } catch (error) {
    const unavailable = `the name reader did not load: ${messageOf(error)}`
    return { read: 0, empty: 0, waiting, unscanned, unavailable, problems: [] }
  }
  const { names, problems } = await readBoxes(data, unread, reader)
  let read = 0
  let empty = 0
  for (const code of new Set(unread.map(paper => paper.code))) {
    const own = names.filter(name => name.paper.code === code)
    const guesses = await changeResults(data, code, results => keepGuesses(results, own))
    read += guesses.filter(text => text !== '').length
    empty += guesses.filter(text => text === '').length
  }
  return { read, empty, waiting: waiting - read - empty, unscanned, problems }
}

interface ReadName {
  paper: UnnamedPaper
  text: string
  readAt: string
}

async function readBoxes(
  data: string,
  papers: UnnamedPaper[],
  reader: NameReader,
): Promise<{ names: ReadName[]; problems: string[] }> {
  const names: ReadName[] = []
  const problems: string[] = []
  const boxes = await nameBoxPictures(data, papers)
  for (const [index, paper] of papers.entries()) {
    try {
      const box = boxes[index]!
      if (box instanceof Error) throw box
      names.push({ paper, text: await reader(box), readAt: new Date().toISOString() })
    } catch (error) {
      problems.push(`${paperLabel(paper.code, paper.paper)}: ${messageOf(error)}`)
    }
  }
  return { names, problems }
}

/** Keeps what was read of a printing's names, in one short step, so a name typed meanwhile is not
 * lost, and gives the readings that are now their papers' guesses. What was read of a scan is
 * history whatever has happened since. It is the paper's guess only while that scan is still its
 * last: a page scanned again meanwhile is read again, from its new picture. */
function keepGuesses(
  results: Results,
  names: ReadName[],
): { events: HistoryEvent[]; value: string[] } {
  const events: HistoryEvent[] = []
  const guesses: string[] = []
  for (const { paper, text, readAt } of names) {
    const { paper: number, page, scan } = paper
    const record = results.papers[String(number)]
    if (!record) continue
    events.push({ event: 'name-read', paper: number, scan, readAt, text })
    if (record.pages[page]?.scan !== scan) continue
    record.nameGuess = { text, scan }
    guesses.push(text)
  }
  return { events, value: guesses }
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
