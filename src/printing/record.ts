/** A printing: papers made together, under one code. */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Box, PaperLayout } from '../paper/measurements'
import type { QuizValues } from '../praxis/quiz-values.js'
import { currentGrading } from '../quiz/current-grading'
import { loadQuiz } from '../quiz/files'
import { applyGradingChange } from '../quiz/grading-change'
import type { QuizSource } from '../quiz/quiz'
import { isNotThere, readableError } from '../shared/errors'
import { printedQuizPath, PRINTING_FILES, printingPath, PRINTINGS } from '../storage/paths'
import { loadGradingChanges, type RecordedChange } from './history'

/** One quiz's share of a printing. Without `chosen` it is the whole quiz, and the printing has no
 * other part. With it, the printing is an exam, and the part is the quiz's opening text and its
 * chosen headings: each by its place among the quiz's headings, counted from 1 (`examParts`); in
 * a quiz without headings, each question likewise. */
export interface PrintingPart {
  quiz: string
  chosen?: number[]
}

export interface PrintingPaper {
  number: number
  /** The values this paper drew, one set per part. */
  values: QuizValues[]
  layout: PaperLayout
}

/** The record of one print run. Each paper's code, values and answer boxes are
 * kept, so a scanned page leads back to exactly what that paper asked. The
 * format of saved files, and the code on a paper, carry the name Egret had
 * before, so that folders and papers made under it stay good. */
export interface Printing {
  format: 'praxis-lite-printing/v1'
  code: string
  title: string
  createdAt: string
  duplex: boolean
  parts: PrintingPart[]
  papers: PrintingPaper[]
}

export const PRINTING_CODE = /^[A-HJ-NP-Z2-9]{4}$/

export const paperLabel = (code: string, number: number) =>
  `${code}-${String(number).padStart(3, '0')}`

export const paperOf = (printing: Printing, number: number): PrintingPaper | undefined =>
  printing.papers.find(paper => paper.number === number)

export const nameBoxOf = (paper: PrintingPaper): Box | undefined =>
  paper.layout.boxes.find(box => box.kind === 'name')

/** The first box of an answer. All the boxes of one answer are on one page. */
export const answerBoxOf = (paper: PrintingPaper, key: string): Box | undefined =>
  paper.layout.boxes.find(box => box.kind !== 'name' && box.key === key)

/** Every folder in `printings/` named as a printing's code, links to folders included, as the
 * folder is read as it is found. */
export async function existingPrintings(data: string): Promise<string[]> {
  try {
    return (await readdir(join(data, PRINTINGS), { withFileTypes: true }))
      .filter(
        entry => (entry.isDirectory() || entry.isSymbolicLink()) && PRINTING_CODE.test(entry.name),
      )
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if (isNotThere(error)) return []
    throw error
  }
}

/** A printing with the quizzes it is graded by: its own copy of each as printed, with every change
 * of grading since put on it. Grading reads these, so later edits to a quiz in `quizzes/` never
 * change a paper already printed. */
export async function loadPrinting(
  data: string,
  code: string,
): Promise<{ printing: Printing; sources: QuizSource[] }> {
  const printing = await readRecord(data, code)
  const changes = await loadGradingChanges(data, code)
  requireOwnQuizzes(printing, changes)
  const sources = await Promise.all(
    printing.parts.map(async ({ quiz }) => {
      const printed = await loadQuiz(join(data, ...printedQuizPath(code, quiz)), quiz)
      return changes
        .filter(change => change.quiz === quiz)
        .reduce((source, change) => withChange(code, source, change), printed)
    }),
  )
  return { printing, sources }
}

async function readRecord(data: string, code: string): Promise<Printing> {
  if (!PRINTING_CODE.test(code)) throw new Error(`${code} is not a printing code`)
  const path = join(data, ...printingPath(code, PRINTING_FILES.record))
  const printing = JSON.parse(await readFile(path, 'utf8')) as Printing
  if (printing.format !== 'praxis-lite-printing/v1' || printing.code !== code) {
    throw new Error(`${code}: unreadable printing record`)
  }
  return printing
}

/** The papers are not graded past a change that is of no quiz of theirs. */
function requireOwnQuizzes({ code, parts }: Printing, changes: RecordedChange[]): void {
  const stray = changes.find(change => !parts.some(part => part.quiz === change.quiz))
  if (!stray) return
  throw new Error(
    `${code}: the change of grading on line ${stray.line} of its history is of ${stray.quiz}, which the printing is not made of`,
  )
}

/** Puts a change on the quiz and tries it, so that a rule that does not fit its question is found
 * here, with its line. */
function withChange(code: string, source: QuizSource, { change, line }: RecordedChange) {
  try {
    const changed = applyGradingChange(source, change)
    currentGrading(changed)
    return changed
  } catch (error) {
    const { message } = readableError(error)
    throw new Error(
      `${code}: the change of grading on line ${line} of its history cannot be made: ${message}`,
    )
  }
}
