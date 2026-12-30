/** A quiz's editor: the paper, written on as it is printed, with the question in hand beside it
 * (ui/designer). What is changed is saved by itself a moment later, and the paper is drawn again. A
 * quiz the designer does not cover is edited as text. */
import { classesOf } from '../../src/course/parts'
import type { QuizForEditor } from '../../src/course/quiz-list'
import { courseNow, isQuiz, readCourse } from '../course/course-now'
import { makePapersRow } from '../course/make-papers'
import { type Designer, designer } from '../designer/designer'
import { memory, type Screen } from '../memory'
import { readAgain, readAgainButton } from '../navigation'
import { buttonThatAsks } from '../shared/controls'
import { type Child, h, nodesIn } from '../shared/element'
import { ask } from '../shared/server'
import { attempt } from '../shared/work'
import { type Draft, textOf } from './draft'
import { PaperPreview } from './paper-preview'
import { QuizSaver } from './quiz-saver'
import { textFields } from './text-fields'

export async function quizScreen(slug: string): Promise<Screen> {
  const address = `/api/quizzes/${encodeURIComponent(slug)}`
  const quiz = await ask<QuizForEditor>(address)
  if (!memory.course) await readCourse()
  const editor = new QuizEditor(address, quiz)
  return {
    layout: 'wide two',
    nodes: [editor.paperSide, editor.settingsSide],
    hide: () => editor.saver.saveQuietly(),
    unsaved: () => editor.saver.isUnsaved(),
    leave: () => editor.leave(),
  }
}

class QuizEditor {
  readonly saver: QuizSaver
  /** The paper to write on, or the quiz's text, with what stands over it. */
  readonly paperSide: HTMLElement
  /** The question in hand, and the making of papers. */
  readonly settingsSide: HTMLElement
  readonly #opened: QuizForEditor
  readonly #draft: Draft
  readonly #preview: PaperPreview
  readonly #writing = h('div')
  readonly #settings = h('div')
  readonly #undoAll: HTMLElement
  /** There while the quiz is written on its paper. */
  #designer: Designer | null = null

  constructor(address: string, quiz: QuizForEditor) {
    this.#opened = quiz
    this.#draft = {
      written: 'form' in quiz ? { form: quiz.form } : { text: textOf(quiz) },
    }
    this.saver = new QuizSaver(address, quiz, this.#draft, () => this.#tellStopped())
    this.#preview = new PaperPreview(address, this.#draft, preview => this.#designer?.show(preview))
    this.#undoAll = this.#undoAllButton()
    this.paperSide = h(
      'section',
      { class: 'body' },
      h('p', {}, wayBack(quiz.slug)),
      h(
        'div',
        { class: 'row ends' },
        h('div', { class: 'row views' }, this.#viewButtons(), this.#preview.otherNumbers),
        this.saver.status,
      ),
      this.#writing,
      this.#preview.pages,
    )
    this.settingsSide = h(
      'section',
      { class: 'paper-side' },
      this.#preview.problem,
      this.#settings,
      h(
        'div',
        { class: 'numbers' },
        h('strong', {}, 'Make the papers'),
        makePapersRow(quiz.slug, { before: () => this.saver.save(), after: readCourse }),
      ),
    )
    this.#draw()
    void this.#preview.draw()
  }

  /** What is yet to be saved is saved. The course is read anew after it, which lists the quiz. */
  async leave(): Promise<void> {
    if (!this.saver.isStopped) await this.saver.save()
    this.#preview.stop()
    memory.course = null
    this.#designer?.destroy()
  }

  #changed(): void {
    this.#undoAll.hidden = false
    this.saver.changed(() => void this.#preview.draw())
  }

  /** Draws what the quiz is written in: its paper, or the boxes of its text. */
  #draw(): void {
    this.#designer?.destroy()
    const { written } = this.#draft
    if ('form' in written) {
      this.#designer = designer(written.form, form => {
        this.#draft.written = { form }
        this.#changed()
      })
      this.#settings.replaceChildren(this.#designer.settings)
      this.#writing.replaceChildren(
        this.#designer.tools,
        this.#designer.paper,
        this.#otherWay('Edit as text', () => this.#editAsText()),
      )
      return
    }
    this.#designer = null
    this.#settings.replaceChildren()
    const { quiz } = this.saver
    this.#writing.replaceChildren(
      ...nodesIn([
        'why' in quiz && h('p', { class: 'note' }, `This quiz is edited as text: ${quiz.why}.`),
        textFields(quiz, written.text, () => this.#changed()),
        this.#otherWay('Edit on the paper', () => this.#editOnPaper()),
      ]),
    )
  }

  #editAsText(): Child {
    this.#draft.written = { text: textOf(this.saver.quiz) }
    this.#draw()
    return null
  }

  #editOnPaper(): Child {
    const { quiz } = this.saver
    if (!('form' in quiz)) {
      return h('span', { class: 'error' }, `This quiz can be edited only as text: ${quiz.why}.`)
    }
    this.#draft.written = { form: quiz.form }
    this.#draw()
    void this.#preview.draw()
    return null
  }

  /** Goes between the paper and the text, once what was changed is saved. */
  #otherWay(label: string, go: () => Child): HTMLElement {
    const said = h('span')
    const press = attempt(said, async () => {
      await this.saver.save()
      return go()
    })
    return h(
      'p',
      { class: 'row quiet' },
      h('button', { class: 'plain', onclick: press }, label),
      said,
      this.#undoAll,
    )
  }

  #undoAllButton(): HTMLElement {
    const button = buttonThatAsks(
      'Put it back as it was when I opened it',
      { question: 'Drop every change made since then?', yes: 'Drop them', no: 'Keep them' },
      async () => {
        await this.saver.save()
        await this.saver.replaceWith(this.#opened)
        await readAgain()
      },
    )
    button.hidden = true
    return button
  }

  /** The buttons that show the paper to write on, or the pages as they are printed. */
  #viewButtons(): HTMLElement[] {
    const { pages } = this.#preview
    const show = (printed: boolean) => {
      this.#writing.hidden = printed
      pages.hidden = !printed
      write.setAttribute('aria-pressed', String(!printed))
      asPrinted.setAttribute('aria-pressed', String(printed))
    }
    const button = (label: string, printed: boolean) =>
      h('button', { 'aria-pressed': String(!printed), onclick: () => show(printed) }, label)
    const write = button('Write', false)
    const asPrinted = button('As printed', true)
    return [write, asPrinted]
  }

  #tellStopped(): void {
    this.paperSide.append(
      h(
        'p',
        { class: 'error' },
        'This quiz was changed elsewhere since it was opened here. ',
        readAgainButton('Show it as it is now'),
      ),
    )
  }
}

/** The link to the class the quiz is in, or to the list of quizzes when it is in none. */
function wayBack(slug: string): HTMLElement {
  const classes = classesOf(courseNow().course)
  const place = classes.findIndex(one => one.items.some(item => isQuiz(item, slug)))
  const home = classes[place]
  return home
    ? h('a', { href: `#c/${home.id}` }, `← Class ${place + 1}: ${home.title}`)
    : h('a', { href: '#q' }, '← All quizzes')
}
