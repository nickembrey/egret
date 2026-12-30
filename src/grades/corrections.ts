/** What the instructor says of a paper: its name, and what its boxes hold. */
import { composePaper } from '../printing/compose'
import type { HistoryEvent } from '../printing/history'
import {
  answerBoxOf,
  loadPrinting,
  paperLabel,
  paperOf,
  type PrintingPaper,
} from '../printing/record'
import { choicesOf } from '../quiz/choices'
import { CELLS } from '../quiz/notation'
import type { PaperQuestion } from '../quiz/quiz'
import { changeResults, type PaperRecord, recordOf } from './results'

const LONGEST_NAME = 200

/** What a corrected reading may say: nothing, what a number's cells hold, or which boxes are
 * ticked. */
export function canBeWritten(question: PaperQuestion, text: string): boolean {
  if (text === '') return true
  // Whatever the cells can hold, one character to a cell, an empty cell between written ones as a
  // space.
  if (question.kind === 'numeric') return text.length <= CELLS
  // One printed box, or several when more than one is ticked: their places from 0, in order, with
  // commas.
  const boxes = text.split(',')
  const count = choicesOf(question).length
  return boxes.every(
    (box, place) =>
      /^(0|[1-9]\d*)$/.test(box) &&
      Number(box) < count &&
      (place === 0 || Number(box) > Number(boxes[place - 1])),
  )
}

/** Sets a paper's name, or says what its boxes hold (null takes a correction
 * back). What it replaces stays in the printing's history. */
export async function saveCorrections(
  data: string,
  code: string,
  number: number,
  change: { name?: string; corrections?: Record<string, string | null> },
): Promise<void> {
  const { printing, sources } = await loadPrinting(data, code)
  const paper = paperOf(printing, number)
  if (!paper) throw new Error(`printing ${code} has no paper ${number}`)
  const label = paperLabel(code, number)
  const name = change.name?.trim()
  if (name !== undefined && name.length > LONGEST_NAME) {
    throw new Error(`a name is at most ${LONGEST_NAME} characters`)
  }
  const corrections = Object.entries(change.corrections ?? {}).map(([key, text]): Correction => ({
    key,
    text: text?.trim() ?? null,
  }))
  requireWritable(corrections, composePaper(printing, sources, paper).questions, label)
  await changeResults(data, code, results => {
    const record = recordOf(results, number)
    const events = corrections.map(correction => correct(record, paper, label, correction))
    if (name !== undefined) {
      record.name = name
      events.unshift({ event: 'name', paper: number, name })
    }
    return { events, value: undefined }
  })
}

/** What a box holds, or null to take back what was said of it. */
interface Correction {
  key: string
  text: string | null
}

function requireWritable(
  corrections: Correction[],
  questions: Map<string, PaperQuestion>,
  label: string,
): void {
  for (const { key, text } of corrections) {
    const question = questions.get(key)
    if (!question) throw new Error(`paper ${label} has no question ${key}`)
    if (text !== null && !canBeWritten(question, text)) {
      throw new Error(
        `${key}: say what is written: what the cells hold, one character each, or the places of the boxes ticked`,
      )
    }
  }
}

/** Only a scanned answer can be said to hold something. */
function correct(
  record: PaperRecord,
  paper: PrintingPaper,
  label: string,
  { key, text }: Correction,
): HistoryEvent {
  const { page } = answerBoxOf(paper, key)!
  if (!record.pages[String(page)]) {
    throw new Error(`${key}: page ${page} of paper ${label} has not been scanned`)
  }
  if (text === null) delete record.answers[key]?.correction
  else record.answers[key] = { ...record.answers[key], correction: text }
  return { event: 'correction', paper: paper.number, key, text }
}
