/** How an answer, its reading and its right answer are said. */
import type { AnswerShown, PaperShown } from './printing-shown'

/** What stands for each answer on its paper's line, and what that says. */
export const MARKS = {
  correct: ['✓', 'right'],
  wrong: ['✕', 'wrong'],
  blank: ['–', 'left blank'],
  check: ['?', 'to check'],
  missing: ['·', 'not scanned'],
} as const

type Reading = NonNullable<AnswerShown['reading']>

/** How sure the reader was, never said as more than it was: 99.9% is not 100%. */
export const sureness = ({ confidence }: Reading): string =>
  `${Math.floor(confidence * 1000) / 10}% sure`

/** The right answer as the paper has it: for a question with boxes, the box by its place and its
 * words, since the grader goes by the box and two boxes may carry the same words. */
export const rightAnswer = ({ expectedBox, expected }: AnswerShown): string =>
  expectedBox === null ? expected : boxInWords(expectedBox, expected)

const boxInWords = (place: number, words: string): string => `box ${place + 1} “${words}”`

/** How a reading of tick boxes is said: each box ticked by its place among the printed boxes and
 * its words in quotes, one after another, so that two boxes ticked never read as one box whose own
 * words say both. */
const tickedInWords = ({ options }: AnswerShown, text: string): string =>
  text
    .split(',')
    .map(place => boxInWords(Number(place), options[Number(place)] ?? '?'))
    .join('; ')

/** What Egret read. */
export function readInWords(answer: AnswerShown): string {
  const { reading, kind } = answer
  if (!reading) return ''
  if (reading.state === 'blank') return 'nothing written'
  if (kind === 'numeric') return `${reading.text || '?'} (${sureness(reading)})`
  if (reading.state === 'read') return tickedInWords(answer, reading.text)
  const ticked = reading.text ? `${tickedInWords(answer, reading.text)}, with ` : ''
  return `${ticked}a mark the reader was not sure of`
}

/** What the instructor said is written. */
export function saidInWords(answer: AnswerShown): string {
  const said = answer.said ?? ''
  if (said === '') return 'nothing'
  return answer.kind === 'numeric' ? said : tickedInWords(answer, said)
}

export function pointsInWords(paper: PaperShown): string {
  if (!paper.scanned) return 'not scanned'
  const isPartial = paper.open || paper.unscanned.length
  return `${paper.earned} of ${paper.possible}${isPartial ? ' so far' : ''}`
}
