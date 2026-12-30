/** Grades papers by what was read and what the instructor said of it. */
import { gradeSubmission } from '../praxis/lesson.js'
import { type ComposedPaper, composePaper } from '../printing/compose'
import { answerBoxOf, loadPrinting, paperLabel, paperOf, type Printing } from '../printing/record'
import { TRUE_FALSE } from '../quiz/blocks-from-node'
import { type PaperQuestion, pointsOf, type QuizSource } from '../quiz/quiz'
import { MATCH, SEEN, SURE } from '../scan/digits'
import type { Reading } from '../scan/reading'
import { sumPoints } from '../shared/points'
import { loadResults, type PaperRecord } from './results'

/** correct, wrong and blank are grades. check is a reading the reader was not
 * sure of, which has no grade until the instructor says what is written.
 * missing has not been scanned. */
type Status = 'correct' | 'wrong' | 'blank' | 'check' | 'missing'

/** `expectedBox` is the place, from 0, of the printed box that is the right answer of a question
 * with boxes: the grader goes by the box, and two boxes may carry the same words. `said` is what
 * the instructor said the box holds, when `corrected`. `readRight` says whether what the reader
 * read, taken as written, is graded right by the quiz's rules: null when nothing was read or the
 * reading is unclear. */
interface AnswerGrade {
  key: string
  kind: PaperQuestion['kind']
  prompt: string
  options: string[]
  expected: string
  expectedBox: number | null
  points: number
  reading: Reading | null
  corrected: boolean
  said: string | null
  readRight: boolean | null
  status: Status
  earned: number | null
}

/** `unscanned` lists the paper's pages not yet scanned; `open` counts its answers not yet graded,
 * waiting to be checked or on a page not scanned. */
export interface PaperGrade {
  number: number
  label: string
  name: string
  scanned: boolean
  unscanned: number[]
  answers: AnswerGrade[]
  earned: number
  possible: number
  open: number
}

/** Whether a number read as a wrong answer may still be a right one misread:
 * putting, at each digit, the digit read or any other digit some network
 * sees there gives a number Praxis grades right (so a tolerance and a
 * leading zero count as they do in grading). Such a reading goes to the
 * instructor, so that a right answer is not graded wrong with nobody
 * looking. */
export function couldBeRight(reading: Reading, isRight: (text: string) => boolean): boolean {
  if (!reading.seen || !/^\d+$/.test(reading.text) || reading.seen.length !== reading.text.length) {
    return false
  }
  // At each digit, the digit read and every other digit some network sees there.
  const choices = [...reading.text].map((digit, place) => [
    ...new Set([
      digit,
      ...reading.seen![place]!.flatMap((chance, other) => (chance >= SEEN ? [String(other)] : [])),
    ]),
  ])
  // Every way is tried: six cells of ten digits are a million, which Praxis's grader answers in a
  // fraction of a second.
  const tryFrom = (place: number, text: string): boolean =>
    place === choices.length
      ? isRight(text)
      : choices[place]!.some(digit => tryFrom(place + 1, text + digit))
  return tryFrom(0, '')
}

function gradePaper(
  printing: Printing,
  composed: ComposedPaper,
  number: number,
  record: PaperRecord | undefined,
): PaperGrade {
  const answers = [...composed.questions].map(([key, question]): AnswerGrade => {
    const stored = record?.answers[key]
    const reading = stored?.reading ?? null
    const worth = pointsOf(question)
    const corrected = stored?.correction !== undefined
    // The choices as this paper words them.
    const choices =
      question.kind === 'multiple-choice'
        ? (composed.options.get(key) ?? question.options)
        : question.kind === 'true-false'
          ? TRUE_FALSE
          : []
    // Praxis's own grader decides whether what is written is right. What a number's cells hold goes
    // to Praxis's grader as it is, which reads the number it begins with. More than one box ticked,
    // which Praxis cannot have, is graded as wrong.
    const isRight = (text: string) =>
      (question.kind === 'numeric' || !text.includes(',')) &&
      gradeSubmission([question], {
        [question.id]: question.kind === 'true-false' ? (text === '0' ? 'true' : 'false') : text,
      }).perQuestion[question.id] === true
    const base = {
      key,
      kind: question.kind,
      prompt: composed.prompts.get(key) ?? question.prompt,
      points: worth,
      reading,
      corrected,
      said: stored?.correction ?? null,
      readRight: reading?.state === 'read' ? isRight(reading.text) : null,
      options: choices,
      expectedBox:
        question.kind === 'multiple-choice'
          ? question.answerIndex
          : question.kind === 'true-false'
            ? question.answer
              ? 0
              : 1
            : null,
      expected:
        question.kind === 'numeric'
          ? String(question.answer) + (question.tolerance ? ` (within ${question.tolerance})` : '')
          : question.kind === 'multiple-choice'
            ? (choices[question.answerIndex] ?? '')
            : question.answer
              ? 'True'
              : 'False',
    }
    const { page } = answerBoxOf(paperOf(printing, number)!, key)!
    if (!record?.pages[String(page)]) return { ...base, status: 'missing', earned: null }
    const read = reading && reading.state !== 'unclear' ? reading : null
    // A number read as the right answer needs less confidence than any other reading (MATCH in
    // digits.ts).
    const matches =
      read !== null &&
      question.kind === 'numeric' &&
      read.state === 'read' &&
      read.confidence >= MATCH &&
      isRight(read.text)
    const written = corrected
      ? stored!.correction!
      : read && (read.confidence >= SURE || matches)
        ? read.text
        : null
    if (written === null) return { ...base, status: 'check', earned: null }
    if (written === '') return { ...base, status: 'blank', earned: 0 }
    const right = isRight(written)
    if (
      !right &&
      !corrected &&
      question.kind === 'numeric' &&
      reading &&
      couldBeRight(reading, isRight)
    ) {
      return { ...base, status: 'check', earned: null }
    }
    return { ...base, status: right ? 'correct' : 'wrong', earned: right ? worth : 0 }
  })
  const pages = paperOf(printing, number)!.layout.pages
  return {
    number,
    label: paperLabel(printing.code, number),
    name: record?.name ?? '',
    scanned: Object.keys(record?.pages ?? {}).length > 0,
    answers,
    unscanned: Array.from({ length: pages }, (_unused, index) => index + 1).filter(
      page => !record?.pages[String(page)],
    ),
    earned: sumPoints(answers.map(answer => answer.earned ?? 0)),
    possible: sumPoints(answers.map(answer => answer.points)),
    open: answers.filter(answer => answer.earned === null).length,
  }
}

export async function gradePrinting(
  data: string,
  code: string,
): Promise<{ printing: Printing; sources: QuizSource[]; papers: PaperGrade[] }> {
  const { printing, sources } = await loadPrinting(data, code)
  const results = await loadResults(data, code)
  return {
    printing,
    sources,
    papers: printing.papers.map(paper =>
      gradePaper(
        printing,
        composePaper(printing, sources, paper),
        paper.number,
        results.papers[String(paper.number)],
      ),
    ),
  }
}
