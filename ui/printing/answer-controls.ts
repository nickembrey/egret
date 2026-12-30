/** The controls to say what is written in an answer's box, or which of its boxes are ticked. */
import { LEFT_ALONE } from '../shared/controls'
import { h } from '../shared/element'
import type { AnswerShown } from './printing-shown'

/** A button's work that says what the answer holds. `text` is asked for once the button is pressed.
 */
type SayIs = (text: () => string) => (event: Event) => unknown

export const answerControls = (answer: AnswerShown, sayIs: SayIs): HTMLElement =>
  answer.kind === 'numeric' ? numberControls(answer, sayIs) : boxControls(answer, sayIs)

/** What the controls start from: what the instructor said before, or else what was read, sure or
 * not. */
function startOf({ corrected, said, reading }: AnswerShown): string {
  if (corrected) return said ?? ''
  return reading && reading.state !== 'blank' ? reading.text : ''
}

function numberControls(answer: AnswerShown, sayIs: SayIs): HTMLElement {
  const box = h('input', {
    type: 'text',
    maxlength: 6,
    value: startOf(answer),
    class: 'cells',
    ...LEFT_ALONE,
  })
  const typed = () => {
    if (!box.value.trim()) {
      throw new Error('Type what is written, or press “Nothing is written”.')
    }
    return box.value
  }
  return h(
    'div',
    { class: 'row' },
    h('label', {}, 'What is written? ', box),
    h('button', { class: 'primary', onclick: sayIs(typed) }, 'Save'),
    h('button', { onclick: sayIs(() => '') }, 'Nothing is written'),
  )
}

/** Any of the printed boxes may be ticked, also more than one. That none is ticked is said with its
 * own button. */
function boxControls(answer: AnswerShown, sayIs: SayIs): HTMLElement {
  const ticked = startOf(answer).split(',')
  const boxes = answer.options.map((_, place) =>
    h('input', { type: 'checkbox', checked: ticked.includes(String(place)) }),
  )
  const chosen = () => {
    const places = boxes.flatMap((box, place) => (box.checked ? [place] : []))
    if (!places.length) {
      throw new Error('Tick the boxes that are ticked on the paper, or press “None is ticked”.')
    }
    return places.join(',')
  }
  return h(
    'div',
    { class: 'row' },
    'Which boxes are ticked?',
    boxes.map((box, place) => h('label', {}, box, ` ${answer.options[place]}`)),
    h('button', { class: 'primary', onclick: sayIs(chosen) }, 'Save'),
    h('button', { onclick: sayIs(() => '') }, 'None is ticked'),
  )
}
