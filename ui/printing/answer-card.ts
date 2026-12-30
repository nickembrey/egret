/** One answer: its picture beside the right answer, what was read, what the instructor said, and
 * the controls to say what the box holds or take that back. The grade follows from that by the
 * quiz's own rules. */
import { type Child, h } from '../shared/element'
import { answerControls } from './answer-controls'
import { MARKS, readInWords, rightAnswer, saidInWords } from './answer-words'
import { handwriting } from './pictures'
import { isToCheck, type PlacedAnswer, sameAnswerIn } from './printing-shown'
import type { PrintingWork } from './printing-work'

/** `namesPaper` is whether the card says which paper it is of, as it does out of the paper itself.
 * After a save the card is replaced, where it stands, by the same answer as it then is. */
export function answerCard(
  work: PrintingWork,
  placed: PlacedAnswer,
  namesPaper = true,
): HTMLElement {
  const { paper, answer } = placed
  const said = h('div')
  const sayIs = (text: () => string | null) =>
    work.attempt(said, async () => {
      const view = await work.save(paper, { corrections: { [answer.key]: text() } })
      work.putBack(placed)
      work.show(view)
      card.replaceWith(answerCard(work, sameAnswerIn(view, placed), namesPaper))
    })
  const controls = answerControls(answer, sayIs)
  const undo =
    answer.corrected &&
    h('button', { class: 'plain', onclick: sayIs(() => null) }, 'Undo my change')
  const card = h(
    'div',
    { class: 'answer' },
    heading(placed, namesPaper),
    besideRightAnswer(work, placed),
    h(
      'div',
      { class: 'row' },
      h(
        'span',
        { class: 'quiet' },
        answer.reading !== null && `Read as ${readInWords(answer)}`,
        answer.corrected && ` · You said: ${saidInWords(answer)}`,
      ),
    ),
    isToCheck(answer) ? controls : shownWhenAsked(controls, undo, answer.corrected),
    said,
  )
  return card
}

function heading({ paper, answer }: PlacedAnswer, namesPaper: boolean): HTMLElement {
  const [, status] = MARKS[answer.status]
  return h(
    'div',
    { class: 'row ends' },
    h(
      'div',
      { title: answer.key },
      namesPaper && h('span', { class: 'quiet' }, `Paper ${paper.label} · `),
      h('strong', {}, answer.prompt),
    ),
    h(
      'span',
      { class: `tag status-${answer.status}` },
      status,
      answer.earned !== null && ` · ${answer.earned} of ${answer.points}`,
    ),
  )
}

/** The handwriting with the right answer always beside it, so the two are compared at a glance. */
export function besideRightAnswer(
  work: PrintingWork,
  { paper, answer }: PlacedAnswer,
): HTMLElement {
  const { picture: file, scan, expectedBox } = answer
  return h(
    'div',
    { class: 'beside' },
    handwriting({
      code: work.code,
      paper: paper.number,
      file,
      scan,
      shows: 'the answer as written',
    }),
    h(
      'div',
      { class: `right-answer${expectedBox === null ? '' : ' words'}` },
      h('small', {}, 'Right answer'),
      h('strong', {}, rightAnswer(answer)),
    ),
  )
}

/** An answer that waits shows its controls; one that is graded shows them when asked, so a class
 * reads as answers, not as forms. */
function shownWhenAsked(controls: HTMLElement, undo: Child, isCorrected: boolean): Child {
  controls.hidden = true
  const ask = () => {
    controls.hidden = false
    button.remove()
  }
  const label = isCorrected ? 'Change what I said' : 'Egret misread this'
  const button = h('button', { class: 'plain', onclick: ask }, label)
  return [h('div', { class: 'row' }, button, undo), controls]
}
