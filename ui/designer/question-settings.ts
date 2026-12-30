/** The settings of the question in hand: its right answer, and its points. */
import { PLAIN_NUMBER } from '../../src/quiz/notation'
import { type Child, h } from '../shared/element'
import { addLineAbove, removeQuestion } from './blocks'
import { type Boxes, plainButton } from './boxes'
import { isQuestion, type QUESTIONS } from './schema'
import { questionAt, questionWithId } from './selection'

const KINDS: Record<keyof typeof QUESTIONS, string> = {
  numeric: 'a number',
  choices: 'choices',
  true_false: 'true or false',
}

export function questionSettings(boxes: Boxes): HTMLElement {
  const { quiz } = boxes
  const question = questionAt(quiz.state)
  if (!question) return pressAQuestion()
  const id = question.node.attrs.id as string
  const kind = question.node.type.name as keyof typeof QUESTIONS
  return h(
    'div',
    { class: 'numbers' },
    heading(boxes, id, kind),
    kind === 'numeric' ? numberSettings(boxes, id) : boxes.line(() => whereToTick(boxes, id)),
    labelled(
      'Points',
      boxes.input('Points', { class: 'small', inputmode: 'decimal' }, link(boxes, id, 'points')),
    ),
    h(
      'div',
      { class: 'row' },
      plainButton('Write something above it', () => quiz.run(addLineAbove)),
      plainButton('Remove this question', () => quiz.run(removeQuestion)),
    ),
  )
}

const pressAQuestion = () =>
  h(
    'div',
    { class: 'numbers' },
    h('p', { class: 'quiet' }, 'Press a question on the paper to set its right answer and points.'),
  )

const labelled = (label: string, box: HTMLElement) => h('label', {}, label, box)

/** Ties a box to an attribute of the question. */
const link = ({ quiz }: Boxes, id: string, name: string) => ({
  read: () => quiz.inQuestion(id, name),
  write: (typed: string) => quiz.setInQuestion(id, name, typed),
})

function heading(boxes: Boxes, id: string, kind: keyof typeof QUESTIONS): HTMLElement {
  const line = h('strong')
  const refresh = () => {
    const questions = boxes.quiz.state.doc.children.filter(node => isQuestion(node.type.name))
    const number = questions.findIndex(node => node.attrs.id === id) + 1
    line.textContent = `Question ${number}: ${KINDS[kind]}`
  }
  refresh()
  boxes.add(refresh)
  return line
}

function numberSettings(boxes: Boxes, id: string): Child {
  const { quiz } = boxes
  const answer = boxes.input(
    'Right answer',
    { class: 'right-is', placeholder: 'a number' },
    link(boxes, id, 'answer'),
  )
  const onThisPaper = () => {
    const typed = (quiz.inQuestion(id, 'answer') ?? '').trim()
    const right = quiz.printed.right[id]
    return PLAIN_NUMBER.test(typed) || right === undefined ? '' : `${right} on this paper.`
  }
  const offBy = boxes.input(
    'May be off by',
    { class: 'small', inputmode: 'decimal' },
    link(boxes, id, 'tolerance'),
  )
  return [
    labelled('Right answer', answer),
    namesToPutIn(boxes, answer),
    boxes.line(onThisPaper),
    labelled('May be off by', offBy),
  ]
}

/** The values an answer can be worked out from. Pressing one puts its name in the answer. */
function namesToPutIn({ quiz }: Boxes, answer: HTMLInputElement): Child {
  const names = quiz.values.map(value => value.name)
  if (!names.length) return null
  const putIn = (name: string) => () => {
    answer.setRangeText(name, answer.selectionStart ?? 0, answer.selectionEnd ?? 0, 'end')
    answer.dispatchEvent(new Event('input'))
    answer.focus()
  }
  const buttons = names.map((name, index) => [
    index ? ', ' : '',
    plainButton(name, putIn(name), {
      title: `Put ${name} in the answer`,
      onmousedown: (event: Event) => event.preventDefault(),
    }),
  ])
  return h(
    'p',
    { class: 'quiet' },
    'A number, or worked out from ',
    buttons,
    `, as ${names[0]} * 2.`,
  )
}

function whereToTick({ quiz }: Boxes, id: string): string {
  const node = questionWithId(quiz.state.doc, id)?.node
  const isTicked = node?.attrs.answer || node?.children.some(inner => inner.attrs.right === true)
  return isTicked
    ? 'The right answer is ticked on the paper. The tick is not printed.'
    : 'Press the box of the right answer on the paper.'
}
