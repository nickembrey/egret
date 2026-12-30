/** Grades one answer of a paper. */
import { gradeSubmission } from '../praxis/lesson.js'
import type { ComposedPaper } from '../printing/compose'
import { rightChoice } from '../quiz/choices'
import { type PaperQuestion, pointsOf } from '../quiz/quiz'
import { MATCH, SEEN, SURE } from '../scan/digits'
import type { Reading } from '../scan/reading'
import type { AnswerRecord } from './results'

/** correct, wrong and blank are grades. check is a reading the reader was not
 * sure of, which has no grade until the instructor says what is written.
 * missing has not been scanned. */
type Status = 'correct' | 'wrong' | 'blank' | 'check' | 'missing'

export interface AnswerGrade {
  key: string
  kind: PaperQuestion['kind']
  prompt: string
  points: number
  reading: Reading | null
  corrected: boolean
  /** What the instructor said the box holds, when `corrected`. */
  said: string | null
  /** Whether what the reader read, taken as written, is graded right by the quiz's rules: null when
   * nothing was read or the reading is unclear. */
  readRight: boolean | null
  /** The choices as this paper words them. */
  options: string[]
  /** The place, from 0, of the printed box that is the right answer of a question with boxes: the
   * grader goes by the box, and two boxes may carry the same words. */
  expectedBox: number | null
  expected: string
  status: Status
  earned: number | null
}

/** Whether Praxis's own grader takes a text as a question's right answer. */
type IsRight = (text: string) => boolean

export function gradeAnswer(
  paper: ComposedPaper,
  key: string,
  record: AnswerRecord,
  isScanned: boolean,
): AnswerGrade {
  const question = paper.questions.get(key)!
  const options = paper.options.get(key)!
  const points = pointsOf(question)
  const { reading = null, correction = null } = record
  const isRight: IsRight = text => isGradedRight(question, text)
  const status = isScanned ? statusOf(question, record, isRight) : 'missing'
  return {
    key,
    kind: question.kind,
    prompt: paper.prompts.get(key)!,
    points,
    reading,
    corrected: correction !== null,
    said: correction,
    readRight: reading?.state === 'read' ? isRight(reading.text) : null,
    options,
    expectedBox: rightChoice(question),
    expected: expectedAnswer(question, options),
    status,
    earned: pointsFor(status, points),
  }
}

/** What a number's cells hold goes to Praxis's grader as it is, which reads the number it begins
 * with. More than one box ticked, which Praxis cannot have, is graded as wrong. */
function isGradedRight(question: PaperQuestion, text: string): boolean {
  if (question.kind !== 'numeric' && text.includes(',')) return false
  const answer = question.kind === 'true-false' ? String(text === '0') : text
  const graded = gradeSubmission([question], { [question.id]: answer })
  return graded.perQuestion[question.id] === true
}

function expectedAnswer(question: PaperQuestion, options: string[]): string {
  if (question.kind !== 'numeric') return options[rightChoice(question)!]!
  const { answer, tolerance } = question
  return String(answer) + (tolerance ? ` (within ${tolerance})` : '')
}

function pointsFor(status: Status, points: number): number | null {
  if (status === 'missing' || status === 'check') return null
  return status === 'correct' ? points : 0
}

function statusOf(question: PaperQuestion, record: AnswerRecord, isRight: IsRight): Status {
  const written = trustedText(question, record, isRight)
  if (written === null) return 'check'
  if (written === '') return 'blank'
  if (isRight(written)) return 'correct'
  const wasRead = record.correction === undefined && question.kind === 'numeric'
  return wasRead && couldBeRight(record.reading!, isRight) ? 'check' : 'wrong'
}

/** What is written, by the instructor's word or else by a reading sure enough; null when neither
 * says. */
function trustedText(
  question: PaperQuestion,
  { reading, correction }: AnswerRecord,
  isRight: IsRight,
): string | null {
  if (correction !== undefined) return correction
  if (!reading || reading.state === 'unclear') return null
  const { state, text, confidence } = reading
  // A number read as the right answer needs less confidence than any other reading.
  const matches =
    question.kind === 'numeric' && state === 'read' && confidence >= MATCH && isRight(text)
  return confidence >= SURE || matches ? text : null
}

/** Whether a number read as a wrong answer may still be a right one misread:
 * putting, at each digit, the digit read or any other digit some network
 * sees there gives a number Praxis grades right (so a tolerance and a
 * leading zero count as they do in grading). Such a reading goes to the
 * instructor, so that a right answer is not graded wrong with nobody
 * looking. */
export function couldBeRight({ text, seen }: Reading, isRight: IsRight): boolean {
  if (!seen || !/^\d+$/.test(text) || seen.length !== text.length) return false
  const choices = seen.map((chances, place) => {
    const others = chances.flatMap((chance, digit) => (chance >= SEEN ? [String(digit)] : []))
    return [...new Set([text[place]!, ...others])]
  })
  // Every way is tried: six cells of ten digits are a million, which Praxis's grader answers in a
  // fraction of a second.
  const tryFrom = (place: number, begun: string): boolean =>
    place === choices.length
      ? isRight(begun)
      : choices[place]!.some(digit => tryFrom(place + 1, begun + digit))
  return tryFrom(0, '')
}
