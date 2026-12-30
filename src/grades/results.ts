/** What is known of the papers of a printing since they were printed. */
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addHistory, type HistoryEvent } from '../printing/history'
import type { Reading } from '../scan/reading'
import { inTurn } from '../shared/queue'
import { safePath, readIfThere } from '../storage/data-folder'
import { PRINTING_FILES, printingPath } from '../storage/paths'

export interface AnswerRecord {
  /** What the reader made of the box. */
  reading?: Reading
  /** What the instructor says is written there, which stands over the reading. Empty means nothing
   * is written. */
  correction?: string
}

export interface PaperRecord {
  /** The paper's name. Only the instructor sets it. */
  name: string
  /** What the name reader (`readNames`) made of the name box, and the scan it read it from. A
   * suggestion, never the name. */
  nameGuess?: { text: string; scan: string }
  pages: Record<string, { scan: string; readAt: string; marksFound: number }>
  answers: Record<string, AnswerRecord>
}

/** Everything learned about a printing's papers after printing: scans read, names, corrected
 * readings. */
export interface Results {
  format: 'praxis-lite-results/v1'
  papers: Record<string, PaperRecord>
}

export async function loadResults(data: string, code: string): Promise<Results> {
  // Read as it is found, through a link too; only writing looks at where a file leads
  // (`safePath`).
  const text = await readIfThere(join(data, ...printingPath(code, PRINTING_FILES.results)))
  if (text === null) return { format: 'praxis-lite-results/v1', papers: {} }
  const results = JSON.parse(text) as Results
  if (results.format !== 'praxis-lite-results/v1') {
    throw new Error(`${code}: unreadable results file`)
  }
  return results
}

/** Writes the papers' present state and records what changed in the printing's history. Everything
 * that can be refused comes first: where the state is written is looked at, and the new state is
 * written whole beside the old. Only then does the history say what changed, and the one step that
 * puts the new state in its place follows, so the history does not tell of a change that was
 * refused. */
async function saveResults(
  data: string,
  code: string,
  results: Results,
  events: HistoryEvent[],
): Promise<void> {
  const path = await safePath(data, ...printingPath(code, PRINTING_FILES.results))
  const fresh = await safePath(data, ...printingPath(code, `${PRINTING_FILES.results}.new`))
  await writeFile(fresh, JSON.stringify(results, null, 2) + '\n')
  await addHistory(data, code, events)
  await rename(fresh, path)
}

/** Changes a printing's results in one step: reads them, applies the change
 * and saves, with its history. Changes to one printing run one after
 * another, so one never writes over what another saved meanwhile. */
export function changeResults<T>(
  data: string,
  code: string,
  change: (results: Results) => { events: HistoryEvent[]; value: T },
): Promise<T> {
  return inTurn(`results ${data}\n${code}`, async () => {
    const results = await loadResults(data, code)
    const { events, value } = change(results)
    await saveResults(data, code, results, events)
    return value
  })
}

export const recordOf = (results: Results, number: number): PaperRecord =>
  (results.papers[String(number)] ??= { name: '', pages: {}, answers: {} })

/** The file a question's picture is kept in. Each character other than a small letter, a digit, a
 * dot or a dash is written as its number between tildes, so two keys never share a file, on a disk
 * that does not tell capitals from small letters either. */
export const cropName = (key: string) =>
  `q-${[...key].map(character => (/[a-z0-9.-]/.test(character) ? character : `~${character.codePointAt(0)!.toString(16)}~`)).join('')}.png`

/** The file the name box's picture is kept in, as last scanned, for the instructor to look at. The
 * name reader does not read it: it reads the name box from the kept scan the paper's record names
 * (`nameBoxPictures`). */
export const NAME_CROP = 'name.png'
