/** Grades papers by what was read and what the instructor said of it. */
import { composePaper } from '../printing/compose'
import {
  answerBoxOf,
  loadPrinting,
  paperLabel,
  type Printing,
  type PrintingPaper,
} from '../printing/record'
import type { QuizSource } from '../quiz/quiz'
import { sumPoints } from '../shared/points'
import { type AnswerGrade, gradeAnswer } from './grade-answer'
import { loadResults, type PaperRecord } from './results'

export interface PaperGrade {
  number: number
  label: string
  name: string
  scanned: boolean
  answers: AnswerGrade[]
  /** The paper's pages not yet scanned. */
  unscanned: number[]
  earned: number
  possible: number
  /** How many answers are not yet graded, waiting to be checked or on a page not scanned. */
  open: number
}

export async function gradePrinting(
  data: string,
  code: string,
): Promise<{ printing: Printing; sources: QuizSource[]; papers: PaperGrade[] }> {
  const { printing, sources } = await loadPrinting(data, code)
  const results = await loadResults(data, code)
  const papers = printing.papers.map(paper =>
    gradePaper(printing, sources, paper, results.papers[String(paper.number)]),
  )
  return { printing, sources, papers }
}

function gradePaper(
  printing: Printing,
  sources: QuizSource[],
  paper: PrintingPaper,
  record: PaperRecord | undefined,
): PaperGrade {
  const composed = composePaper(printing, sources, paper)
  const isScanned = (page: number) => record?.pages[String(page)] !== undefined
  const answers = [...composed.questions.keys()].map(key =>
    gradeAnswer(
      composed,
      key,
      record?.answers[key] ?? {},
      isScanned(answerBoxOf(paper, key)!.page),
    ),
  )
  const pages = Array.from({ length: paper.layout.pages }, (_unused, index) => index + 1)
  return {
    number: paper.number,
    label: paperLabel(printing.code, paper.number),
    name: record?.name ?? '',
    scanned: Object.keys(record?.pages ?? {}).length > 0,
    answers,
    unscanned: pages.filter(page => !isScanned(page)),
    earned: sumPoints(answers.map(answer => answer.earned ?? 0)),
    possible: sumPoints(answers.map(answer => answer.points)),
    open: answers.filter(answer => answer.earned === null).length,
  }
}
