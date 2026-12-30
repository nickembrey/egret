/** What the instructor says of a paper: its name, and what its boxes hold. */
import { composePaper } from '../printing/compose'
import type { HistoryEvent } from '../printing/history'
import { answerBoxOf, loadPrinting, paperLabel, paperOf } from '../printing/record'
import { TRUE_FALSE } from '../quiz/blocks-from-node'
import { CELLS } from '../quiz/notation'
import type { PaperQuestion } from '../quiz/quiz'
import { changeResults, recordOf } from './results'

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
  const count = question.kind === 'multiple-choice' ? question.options.length : TRUE_FALSE.length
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
  const questions = composePaper(printing, sources, paper).questions
  const name = change.name?.trim()
  if (name !== undefined && name.length > 200) throw new Error('a name is at most 200 characters')
  for (const [key, value] of Object.entries(change.corrections ?? {})) {
    const question = questions.get(key)
    const text = value?.trim() ?? null
    if (!question) throw new Error(`paper ${paperLabel(code, number)} has no question ${key}`)
    if (text !== null && !canBeWritten(question, text)) {
      throw new Error(
        `${key}: say what is written: what the cells hold, one character each, or the places of the boxes ticked`,
      )
    }
  }
  await changeResults(data, code, results => {
    const record = recordOf(results, number)
    const events: HistoryEvent[] = []
    if (name !== undefined) {
      record.name = name
      events.push({ event: 'name', paper: number, name: record.name })
    }
    for (const [key, value] of Object.entries(change.corrections ?? {})) {
      const text = value?.trim() ?? null
      const { page } = answerBoxOf(paper, key)!
      // Only a scanned answer can be said to hold something.
      if (!record.pages[String(page)]) {
        throw new Error(
          `${key}: page ${page} of paper ${paperLabel(code, number)} has not been scanned`,
        )
      }
      if (text === null) delete record.answers[key]?.correction
      else record.answers[key] = { ...record.answers[key], correction: text }
      events.push({ event: 'correction', paper: number, key, text })
    }
    return { events, value: undefined }
  })
}
