/** The parts of the paper that show more than their words: a value, a question with what is written
 * in by hand under it, a choice with its box, and what Egret cannot print. */
import type { Node } from 'prosemirror-model'
import type { EditorView, NodeView, ViewMutationRecord } from 'prosemirror-view'
import { CELLS, PLAIN_NUMBER } from '../../src/quiz/notation'
import { h } from '../shared/element'
import { printAsWords } from './blocks'
import type { OpenQuiz, Shown } from './open-quiz'
import { schema } from './schema'

const { nodes } = schema

type Place = () => number | undefined
type PartClass = new (quiz: OpenQuiz, node: Node, place: Place) => NodeView

export const paperParts = (quiz: OpenQuiz) => {
  const drawnBy = (Part: PartClass) => (node: Node, _view: EditorView, place: Place) =>
    new Part(quiz, node, place)
  return {
    value: drawnBy(ValuePart),
    numeric: drawnBy(QuestionPart),
    choices: drawnBy(QuestionPart),
    true_false: drawnBy(QuestionPart),
    option: drawnBy(ChoicePart),
    refused: drawnBy(RefusedPart),
  }
}

/** `contentDOM` holds the words of a part. What stands beside them is not typed in. */
abstract class PaperPart implements NodeView, Shown {
  constructor(
    protected readonly quiz: OpenQuiz,
    protected node: Node,
    protected readonly place: Place,
    readonly dom: HTMLElement,
    readonly contentDOM: HTMLElement | null,
  ) {
    quiz.parts.add(this)
  }

  abstract refresh(): void

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
    this.refresh()
    return true
  }

  ignoreMutation(change: ViewMutationRecord): boolean {
    return change.type !== 'selection' && !(this.contentDOM?.contains(change.target) ?? false)
  }

  stopEvent(event: Event): boolean {
    return event.target instanceof Element && event.target.closest('button') !== null
  }

  destroy(): void {
    this.quiz.parts.delete(this)
  }
}

/** A value shows what the paper on show draws for it. */
class ValuePart extends PaperPart {
  constructor(quiz: OpenQuiz, node: Node, place: Place) {
    super(quiz, node, place, h('span', { class: 'value' }), null)
    this.refresh()
  }

  refresh(): void {
    const name = this.node.attrs.name as string
    const isKnown = this.quiz.values.some(value => value.name === name)
    this.dom.textContent = this.quiz.printed.values[name] ?? name
    this.dom.title = isKnown
      ? `${name}: changes on every paper`
      : `There is no changing number called ${name}`
    this.dom.classList.toggle('lost', !isKnown)
  }

  override ignoreMutation(): boolean {
    return true
  }
}

class QuestionPart extends PaperPart {
  readonly #foot: HTMLElement
  /** What the foot was drawn for last. */
  #drawnFor = ''

  constructor(quiz: OpenQuiz, node: Node, place: Place) {
    const words = h('div')
    const foot = h('div', { class: 'foot', contenteditable: 'false' })
    super(quiz, node, place, h('div', { class: 'question' }, words, foot), words)
    this.#foot = foot
    this.refresh()
  }

  refresh(): void {
    const { id = '', answer = '', points } = this.node.attrs as Record<string, string>
    const worth = Number(points) || 0
    const inWords = JSON.stringify(`  (${worth} ${worth === 1 ? 'point' : 'points'})`)
    this.dom.style.setProperty('--worth', inWords)
    const typed = answer.trim()
    const right = PLAIN_NUMBER.test(typed) ? typed : (this.quiz.printed.right[id] ?? '')
    const now = JSON.stringify([id, typed, right])
    if (now === this.#drawnFor) return
    this.#drawnFor = now
    if (this.node.type === nodes.numeric) {
      this.#foot.replaceChildren(...this.#answerCells(id, right))
    }
    if (this.node.type === nodes.true_false) {
      this.#foot.replaceChildren(
        this.#answerBox(id, typed, 'True'),
        this.#answerBox(id, typed, 'False'),
      )
    }
  }

  /** The boxes a number is written in, one character to each, with the right one in them. */
  #answerCells(id: string, right: string): HTMLElement[] {
    const written = right.length <= CELLS ? right : ''
    const cells = h(
      'button',
      {
        type: 'button',
        class: 'cells',
        'aria-label': right ? `The right answer on this paper is ${right}` : 'Set the right answer',
        title: 'The right answer, which is not printed. Press to change it.',
        onclick: () => this.quiz.goToAnswer(id),
      },
      Array.from({ length: CELLS }, (_, index) => h('span', {}, written[index] ?? '')),
    )
    return [
      h('span', { class: 'answer-word' }, 'Answer'),
      cells,
      h('span', { class: 'cells-word' }, 'one character to a box'),
    ]
  }

  #answerBox(id: string, answer: string, word: 'True' | 'False'): HTMLElement {
    const value = word.toLowerCase()
    const set = () => {
      const tr = this.quiz.setInQuestion(id, 'answer', value)
      if (tr) this.quiz.dispatch(tr)
    }
    return h(
      'div',
      { class: 'option' },
      tickBox(answer === value, `${word} is right`, set),
      h('div', {}, word),
    )
  }
}

class ChoicePart extends PaperPart {
  constructor(quiz: OpenQuiz, node: Node, place: Place) {
    const words = h('div')
    super(quiz, node, place, h('div', { class: 'option' }, h('span'), words), words)
    this.refresh()
  }

  refresh(): void {
    const isRight = this.node.attrs.right as boolean
    const box = h(
      'span',
      { contenteditable: 'false' },
      tickBox(isRight, 'This choice is right', () => this.#makeRight()),
    )
    const shown = this.dom.firstElementChild!
    if (shown.innerHTML !== box.innerHTML) shown.replaceWith(box)
  }

  #makeRight(): void {
    const place = this.place()
    if (place === undefined) return
    const { doc, tr } = this.quiz.state
    const $place = doc.resolve(place)
    $place.parent.forEach((inner, offset) => {
      const pos = $place.start() + offset
      if (inner.type === nodes.option) tr.setNodeAttribute(pos, 'right', pos === place)
    })
    this.quiz.dispatch(tr)
  }
}

class RefusedPart extends PaperPart {
  constructor(quiz: OpenQuiz, node: Node, place: Place) {
    const words = h('pre')
    const print = () => {
      const pos = place()
      if (pos !== undefined) printAsWords(pos)(quiz.state, quiz.view.dispatch)
    }
    const said = h(
      'div',
      { contenteditable: 'false' },
      'Egret cannot print this as it is written. ',
      h('button', { type: 'button', onclick: print }, 'Print it as plain words'),
    )
    super(quiz, node, place, h('div', { class: 'refused' }, said, words), words)
  }

  refresh(): void {
    /* It shows its words and no more. */
  }
}

const tickBox = (isRight: boolean, label: string, press: () => void) =>
  h(
    'button',
    {
      type: 'button',
      class: 'tick',
      role: 'radio',
      'aria-checked': String(isRight),
      'aria-label': label,
      title: 'Press the box of the right answer',
      onmousedown: (event: Event) => event.preventDefault(),
      onclick: press,
    },
    isRight ? '✓' : '',
  )
