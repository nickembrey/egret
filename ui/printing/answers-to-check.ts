/** The answers that wait for the instructor to say what is written. */
import { h } from '../shared/element'
import { answerCard } from './answer-card'
import { checkSheet } from './check-sheet'
import { isToCheck, type PlacedAnswer } from './printing-shown'
import type { PrintingWork } from './printing-work'

/** A number that was read can be confirmed with others read the same; anything else is said one at
 * a time. */
const isReadNumber = ({ answer }: PlacedAnswer): boolean =>
  answer.kind === 'numeric' && answer.reading?.state === 'read'

export function answersToCheck(work: PrintingWork): HTMLElement[] {
  const waiting = work.opened.papers
    .filter(paper => paper.scanned)
    .flatMap(paper => paper.answers.filter(isToCheck).map(answer => ({ paper, answer })))
  if (!waiting.length) return []
  const together = waiting.filter(isReadNumber)
  const single = waiting.filter(placed => !isReadNumber(placed))
  const panel = h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Answers to check'),
    h(
      'p',
      { class: 'quiet' },
      'Egret was not sure what is written here. Say what you see, and it does the grading.',
    ),
    together.length > 0 && [
      h(
        'p',
        { class: 'quiet' },
        'Answers it read as the same number are together. Untick any that say something else, then confirm the rest in one go.',
      ),
      checkSheet(work, together),
    ],
    h(
      'div',
      {},
      single.map(placed => answerCard(work, placed)),
    ),
  )
  return [panel]
}
