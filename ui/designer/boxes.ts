/** The boxes and lines beside the paper that show a part of the quiz. A group of them is brought up
 * to the quiz together. */
import type { Transaction } from 'prosemirror-state'
import { type Attributes, h } from '../shared/element'
import type { OpenQuiz, Shown } from './open-quiz'

/** What a box shows of the quiz, and how it changes that. */
interface Link {
  /** Gives nothing when what the box is for is gone. */
  read: () => string | undefined
  write: (typed: string) => Transaction | null
  /** What of the typed text the quiz keeps. A box whose text says the same is left as it is. */
  kept?: (typed: string) => string
}

/** For a box that takes a name, a number or a formula, which the browser is to leave alone. */
export const TYPED = {
  type: 'text',
  autocomplete: 'off',
  autocapitalize: 'off',
  spellcheck: 'false',
}

export class Boxes implements Shown {
  readonly quiz: OpenQuiz
  readonly #refreshers: (() => void)[] = []

  constructor(quiz: OpenQuiz) {
    this.quiz = quiz
  }

  refresh(): void {
    for (const refresh of this.#refreshers) refresh()
  }

  /** Has something else brought up to the quiz with these boxes. */
  add(refresh: () => void): void {
    this.#refreshers.push(refresh)
  }

  input(label: string, attributes: Attributes, link: Link): HTMLInputElement {
    return this.linked(h('input', { ...TYPED, 'aria-label': label, ...attributes }), link)
  }

  linked<Box extends HTMLInputElement | HTMLTextAreaElement>(box: Box, link: Link): Box {
    const { read, write, kept = typed => typed } = link
    box.value = read() ?? ''
    box.addEventListener('input', () => this.quiz.changeFrom(box, write(box.value)))
    this.add(() => {
      const now = read()
      const isTypedIn = this.quiz.boxTypedIn === box
      if (!isTypedIn && now !== undefined && kept(box.value) !== now) box.value = now
    })
    return box
  }

  /** A line that says something of the quiz, and is not there while it has nothing to say. */
  line(say: () => string): HTMLElement {
    const line = h('p', { class: 'quiet' })
    const refresh = () => {
      line.textContent = say()
      line.hidden = !line.textContent
    }
    refresh()
    this.add(refresh)
    return line
  }
}

export const plainButton = (label: string, press: () => void, attributes: Attributes = {}) =>
  h('button', { type: 'button', class: 'plain', onclick: press, ...attributes }, label)
