/** Papers printed for a test, and what the folder then holds of them. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createPrinting } from '../../src/printing/create'
import type { Printing } from '../../src/printing/record'

/** The folder that a printing is kept in. */
export const printingFolder = (data: string, code: string) => join(data, 'printings', code)

interface ToPrint {
  /** The sample quiz, when none is named. */
  quiz?: string
  copies?: number
  /** Which of its possible values each changing number gets, in the order they are drawn, instead
   * of values drawn by chance. */
  draws?: number[]
}

/** Prints a quiz of the folder. */
export function print(
  data: string,
  { quiz = 'sample-quiz', copies = 1, draws }: ToPrint = {},
): Promise<Printing> {
  const left = [...(draws ?? [])]
  const draw = draws ? () => left.shift()! : undefined
  return createPrinting(data, { title: quiz, parts: [{ quiz }], copies, duplex: false }, draw)
}

export const printedPapers = (data: string, code: string): Promise<Buffer> =>
  readFile(join(printingFolder(data, code), 'papers.pdf'))

/** A line of a printing's history, of whatever kind. */
export interface HistoryLine {
  at: string
  event: string
  paper?: number
  page?: number
  scan?: string
  readAt?: string
  readings?: Record<string, { state: string }>
  key?: string
  text?: string | null
  name?: string
  change?: unknown
  replaced?: unknown
}

export async function historyOf(data: string, code: string): Promise<HistoryLine[]> {
  const text = await readFile(join(printingFolder(data, code), 'history.jsonl'), 'utf8')
  return text
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as HistoryLine)
}
