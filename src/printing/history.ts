/** Everything that happened to a printing, a line each. */
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GradingChange } from '../quiz/quiz'
import { inTurn } from '../shared/queue'
import { safePath, readIfThere } from '../storage/data-folder'
import { PRINTING_FILES, printingPath } from '../storage/paths'

/** One thing that happened to a printing. */
export type HistoryEvent =
  | { event: 'printed'; papers: number }
  /** `readAt` is when the page was read, which for a file of many pages is before the line's own
   * time. */
  | {
      event: 'page-read'
      paper: number
      page: number
      scan: string
      readAt?: string
      readings: Record<string, unknown>
    }
  | { event: 'correction'; paper: number; key: string; text: string | null }
  | { event: 'name'; paper: number; name: string }
  | { event: 'name-read'; paper: number; scan: string; readAt?: string; text: string }
  /** A change of how the papers are graded: what it gives for the quiz, in full, and in `replaced`
   * what each of those was before it, so the rule a change replaces is kept in the line that
   * replaces it. The changes in force are these lines, in order. */
  | { event: 'grading-changed'; quiz: string; change: GradingChange; replaced: GradingChange }

/** Adds to a printing's history, one dated line each. The history is only ever
 * added to: a reading, a correction or a name that is later replaced stays in
 * it, so it can always be said what a grade was reached from. */
export function addHistory(
  data: string,
  code: string,
  events: HistoryEvent[],
  now = new Date(),
): Promise<void> {
  if (!events.length) return Promise.resolve()
  // Whoever adds to one printing's history waits their turn, so each addition is written whole
  // before the next begins and no line is cut in two by another.
  return inTurn(`history ${data}\n${code}`, async () => {
    const path = await safePath(data, ...printingPath(code, PRINTING_FILES.history))
    const at = now.toISOString()
    const lines = events.map(event => JSON.stringify({ at, ...event }) + '\n').join('')
    // Each line starts on a line of its own, also after one that was left unfinished.
    const before = (await readIfThere(path)) ?? ''
    const unfinished = before !== '' && !before.endsWith('\n')
    // Written through to the disk, so what the history is told has happened is not lost with the
    // power.
    await appendFile(path, (unfinished ? '\n' : '') + lines, { flush: true })
  })
}

/** A change of grading, with the line of the history that records it. */
export interface RecordedChange {
  quiz: string
  change: GradingChange
  line: number
}

/** The changes of grading a printing has had, in order, read from its history: each
 * `grading-changed` line holds one. The history is the only place they are kept, so the line that
 * records a change is the change, in one write. */
export async function loadGradingChanges(data: string, code: string): Promise<RecordedChange[]> {
  const history = await readIfThere(join(data, ...printingPath(code, PRINTING_FILES.history)))
  return (history ?? '').split('\n').flatMap((text, index) => {
    const entry = entryOn(text)
    if (entry?.event !== 'grading-changed') return []
    const line = index + 1
    // How the papers are graded is not known when a change cannot be read.
    if (typeof entry.quiz !== 'string') {
      throw new Error(
        `${code}: line ${line} of its history is a change of grading that names no quiz`,
      )
    }
    return [{ quiz: entry.quiz, change: entry.change as GradingChange, line }]
  })
}

/** What a line of the history holds. A line that is not whole, as a stop in the middle of writing
 * it leaves, records nothing and is passed over: a change is reported made only after its whole
 * line is on the disk. */
function entryOn(line: string): { event?: unknown; quiz?: unknown; change?: unknown } | null {
  try {
    const entry: unknown = JSON.parse(line)
    return typeof entry === 'object' ? entry : null
  } catch {
    return null
  }
}
