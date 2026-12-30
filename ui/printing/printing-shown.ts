/** A printing as Egret gives it to its screen. */
import type { PrintingForScreen } from '../../src/web/printing-for-screen'

export type PrintingShown = PrintingForScreen
export type PaperShown = PrintingShown['papers'][number]
export type AnswerShown = PaperShown['answers'][number]

/** An answer with the paper it is on. */
export interface PlacedAnswer {
  paper: PaperShown
  answer: AnswerShown
}

/** An answer as it is in a printing that was read since. */
export function sameAnswerIn({ papers }: PrintingShown, was: PlacedAnswer): PlacedAnswer {
  const paper = papers.find(one => one.number === was.paper.number)!
  return { paper, answer: paper.answers.find(one => one.key === was.answer.key)! }
}

export const isToCheck = ({ status }: AnswerShown): boolean => status === 'check'
