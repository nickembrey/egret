/** The settings of a value: its name, and what it can be. */
import type { FormValue } from '../../src/quiz/editor/form'
import { VALUE_NAME } from '../../src/quiz/notation'
import { type Child, h } from '../shared/element'
import { type Boxes, plainButton, TYPED } from './boxes'
import type { OpenQuiz } from './open-quiz'
import { ToolButton } from './tool-button'
import {
  changeValue,
  FUNCTIONS,
  numbersInWords,
  placeValue,
  removeValue,
  renameValue,
  valueCalled,
} from './values'

export function valueSettings(boxes: Boxes, { name, kind }: FormValue): HTMLElement {
  const { quiz } = boxes
  const problem = h('span', { class: 'error' })
  const put = new ToolButton(quiz, {
    label: 'Put on paper',
    name: `Puts ${name} where the cursor is`,
    command: placeValue(name),
  })
  put.element.className = 'plain'
  boxes.add(() => put.refresh())
  const remove = () =>
    quiz.dispatch(removeValue(quiz.state, name, quiz.printed.values[name] || name))
  return h(
    'div',
    { class: 'number', 'data-value': name },
    h(
      'div',
      { class: 'row' },
      nameBox(quiz, name, problem),
      put.element,
      plainButton('Remove', remove, { 'aria-label': `Remove ${name}` }),
    ),
    WHAT_IT_CAN_BE[kind](boxes, name),
    problem,
  )
}

function nameBox(quiz: OpenQuiz, name: string, problem: HTMLElement): HTMLInputElement {
  const box = h('input', {
    ...TYPED,
    class: 'called',
    value: name,
    'aria-label': `Name of ${name}`,
    title: 'Its name, for working out answers',
    maxlength: 48,
    onchange: () => {
      const typed = box.value.trim()
      problem.textContent = typed === name ? '' : problemWithName(quiz, typed)
      if (problem.textContent) return
      if (typed === name) box.value = name
      else quiz.dispatch(renameValue(quiz.state, name, typed))
    },
  })
  return box
}

function problemWithName(quiz: OpenQuiz, name: string): string {
  if (!VALUE_NAME.test(name)) {
    return 'A name is letters, digits and _, and starts with a letter.'
  }
  if (FUNCTIONS.has(name)) return `${name} has a meaning of its own in a formula.`
  return valueCalled(quiz.state, name) ? 'There is one of that name.' : ''
}

const WHAT_IT_CAN_BE: Record<FormValue['kind'], (boxes: Boxes, name: string) => Child> = {
  number: numberRange,
  calculated: formula,
  choice: choices,
}

/** Ties a box to one part of what the value can be. */
const link = ({ quiz }: Boxes, name: string, key: string) => ({
  read: () => (valueCalled(quiz.state, name) as Record<string, string> | undefined)?.[key],
  write: (typed: string) => changeValue(quiz.state, name, { [key]: typed }),
})

/** The box that takes the cursor when the value is new has the class `range`. */
function numberRange(boxes: Boxes, name: string): Child {
  const box = (label: string, key: 'min' | 'max' | 'step', className = 'small') =>
    boxes.input(
      `${name}: ${label}`,
      { class: className, inputmode: 'decimal' },
      link(boxes, name, key),
    )
  return [
    h(
      'div',
      { class: 'row' },
      'from',
      box('smallest', 'min', 'small range'),
      'to',
      box('largest', 'max'),
      'in steps of',
      box('step', 'step'),
    ),
    boxes.line(() => {
      const value = valueCalled(boxes.quiz.state, name)
      return value?.kind === 'number' ? numbersInWords(value) : ''
    }),
  ]
}

function formula(boxes: Boxes, name: string): Child {
  const box = boxes.input(
    `${name}: how it is worked out`,
    { class: 'range wide' },
    link(boxes, name, 'formula'),
  )
  return [
    h('div', { class: 'row' }, '=', box),
    boxes.line(() => {
      const onThisPaper = boxes.quiz.printed.values[name]
      return onThisPaper === undefined
        ? 'Worked out from the others with + - * / and floor, ceil, round, abs, min and max.'
        : `${onThisPaper} on this paper.`
    }),
  ]
}

function choices(boxes: Boxes, name: string): Child {
  const { quiz } = boxes
  const choicesNow = () => {
    const value = valueCalled(quiz.state, name)
    return value?.kind === 'choice' ? value.choices : []
  }
  const count = choicesNow().length
  if (choicesNow().some(choice => choice.includes('\n'))) {
    return h(
      'p',
      { class: 'quiet' },
      `One of ${count} pieces of more than one line, changed with “Edit as text”.`,
    )
  }
  const linesOf = (typed: string) => typed.split('\n').filter(line => line.trim())
  const box = h('textarea', {
    class: 'range',
    rows: Math.min(8, Math.max(2, count + 1)),
    'aria-label': `${name}: its words, one on each line`,
    spellcheck: 'false',
  })
  return [
    boxes.linked(box, {
      read: () => choicesNow().join('\n'),
      write: typed => changeValue(quiz.state, name, { choices: linesOf(typed) }),
      kept: typed => linesOf(typed).join('\n'),
    }),
    h('p', { class: 'quiet' }, 'Each paper gets one of these lines.'),
  ]
}
