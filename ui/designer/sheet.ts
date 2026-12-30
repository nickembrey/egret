/** The sheet the quiz is written on, with what is printed around it on every page: the marks at the
 * corners, the title, and the boxes for a name, a date and the paper's code. */
import { h } from '../shared/element'
import type { OpenQuiz, Shown } from './open-quiz'

export class Sheet implements Shown {
  readonly element: HTMLElement
  readonly #quiz: OpenQuiz
  readonly #title: HTMLInputElement

  constructor(quiz: OpenQuiz) {
    this.#quiz = quiz
    this.#title = titleBox(quiz)
    this.element = h(
      'div',
      { class: 'quiz-paper' },
      h(
        'div',
        { class: 'furniture' },
        h('i'),
        h('i'),
        this.#title,
        h('span', { class: 'name-word' }, 'Name'),
        h('span', { class: 'name-box' }),
        h('span', { class: 'date-word' }, 'Date taken'),
        h('span', { class: 'code-box', title: 'Each paper has its own code here' }),
      ),
      quiz.writing,
    )
  }

  refresh(): void {
    const title = this.#quiz.state.doc.attrs.title as string
    if (this.#quiz.boxTypedIn !== this.#title && this.#title.value !== title) {
      this.#title.value = title
    }
  }
}

function titleBox(quiz: OpenQuiz): HTMLInputElement {
  const box: HTMLInputElement = h('input', {
    type: 'text',
    class: 'title',
    'aria-label': 'Title, printed at the head of every page',
    placeholder: 'Title',
    maxlength: 200,
    autocomplete: 'off',
    oninput: () => quiz.changeFrom(box, quiz.state.tr.setDocAttribute('title', box.value)),
    onkeydown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      quiz.view.focus()
    },
  })
  return box
}
