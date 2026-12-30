/** What stands beside the paper: the question in hand, and what changes from paper to paper. */
import type { FormValue } from '../../src/quiz/editor/form'
import { h } from '../shared/element'
import { Boxes, plainButton } from './boxes'
import type { OpenQuiz, Shown } from './open-quiz'
import { questionSettings } from './question-settings'
import { questionAt } from './selection'
import { valueSettings } from './value-settings'
import { addValue, anyNumber, unusedName } from './values'

export class Settings implements Shown {
  readonly #quiz: OpenQuiz
  #boxes: Boxes
  /** Which question and which values the boxes were made for. */
  #madeFor = ''

  constructor(quiz: OpenQuiz) {
    this.#quiz = quiz
    this.#boxes = new Boxes(quiz)
  }

  /** The boxes are made again only when they are for other things than before, so that the one that
   * is typed in stays. */
  refresh(): void {
    const question = questionAt(this.#quiz.state)?.node
    const now = JSON.stringify([
      question?.attrs.id,
      question?.type.name,
      this.#quiz.values.map(({ name, kind }) => [name, kind]),
    ])
    if (now !== this.#madeFor) {
      this.#madeFor = now
      this.#boxes = new Boxes(this.#quiz)
      this.#quiz.settings.replaceChildren(questionSettings(this.#boxes), this.#allValues())
    }
    this.#boxes.refresh()
  }

  #allValues(): HTMLElement {
    const { values } = this.#quiz
    return h(
      'div',
      { class: 'numbers' },
      h('strong', {}, 'Different on every paper'),
      !values.length &&
        h(
          'p',
          { class: 'quiet' },
          'Nothing yet: all papers are the same. Select a number on the paper and press “Make it change on every paper”.',
        ),
      values.map(value => valueSettings(this.#boxes, value)),
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'quiet' }, 'Add'),
        this.#addButton('a number', anyNumber),
        this.#addButton('one worked out from others', name => ({
          kind: 'calculated',
          name,
          label: name,
          formula: '1',
        })),
        this.#addButton('one of some words', name => ({
          kind: 'choice',
          name,
          label: name,
          choices: ['one', 'two'],
        })),
      ),
    )
  }

  #addButton(label: string, make: (name: string) => FormValue): HTMLElement {
    return plainButton(label, () => {
      const name = unusedName(this.#quiz.state)
      this.#quiz.dispatch(addValue(this.#quiz.state, make(name)))
      this.#quiz.goToValue(name)
    })
  }
}
