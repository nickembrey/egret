/** The quiz that is open in the designer. What stands on the paper and beside it reads the quiz
 * here, and changes it here. */
import { gapCursor } from 'prosemirror-gapcursor'
import { history } from 'prosemirror-history'
import type { Node } from 'prosemirror-model'
import { EditorState, Selection, type Command, type Transaction } from 'prosemirror-state'
import { tableEditing } from 'prosemirror-tables'
import { EditorView } from 'prosemirror-view'
import type { Preview } from '../../src/course/preview'
import type { FormValue, QuizForm } from '../../src/quiz/editor/form'
import { h } from '../shared/element'
import { formFromPaper } from './form-from-paper'
import { endsWithLine, keepWhole } from './keep-whole'
import { keys } from './keys'
import { pageTurns, showPages } from './page-turns'
import { paperFromForm, type Sources } from './paper-from-form'
import { paperParts } from './paper-parts'
import { fitPasted, linesOfPastedHtml } from './pasting'
import { schema } from './schema'
import { questionAt, questionWithId, valuesOf } from './selection'

/** What the page tells the designer of the paper as printed: its values and right answers, and
 * where its pages begin. */
export type PrintedPaper = Pick<Preview, 'values' | 'right' | 'blocks' | 'turns'>

/** Something that shows a part of the quiz, and is brought up to it after every change. */
export interface Shown {
  refresh(): void
}

export class OpenQuiz {
  state: EditorState
  printed: PrintedPaper = { values: {}, right: {}, blocks: 0, turns: [] }
  /** The editor of the paper, and the element it stands in. */
  readonly view: EditorView
  readonly writing = h('div')
  /** What stands beside the paper: the question in hand, and the values. */
  readonly settings = h('div', { class: 'settings' })
  /** The parts of the paper that show more than their words. */
  readonly parts = new Set<Shown>()
  /** The box beside the paper that is typed in at this moment. */
  boxTypedIn: HTMLElement | null = null
  readonly #sources: Sources = new WeakMap()
  readonly #changed: (form: QuizForm) => void
  readonly #redraw: () => void

  /** `changed` hears of each change to the quiz, and `redraw` of each to what the page shows of
   * it. */
  constructor(form: QuizForm, on: { changed: (form: QuizForm) => void; redraw: () => void }) {
    this.#changed = on.changed
    this.#redraw = on.redraw
    const doc = withLastLine(paperFromForm(form, this.#sources))
    this.state = EditorState.create({
      doc,
      selection: Selection.atEnd(doc),
      plugins: [...keys, gapCursor(), tableEditing(), history(), keepWhole, pageTurns],
    })
    this.view = this.#editor()
  }

  #editor(): EditorView {
    return new EditorView(this.writing, {
      state: this.state,
      attributes: {
        'aria-label': 'The quiz, as it is printed',
        role: 'textbox',
        'aria-multiline': 'true',
      },
      nodeViews: paperParts(this),
      // The tools stay in sight over the paper, so what is written is kept clear of them.
      scrollThreshold: { top: 140, right: 0, bottom: 20, left: 0 },
      scrollMargin: { top: 150, right: 5, bottom: 40, left: 5 },
      transformPastedHTML: linesOfPastedHtml,
      transformPasted: pasted => fitPasted(pasted, this.state),
      dispatchTransaction: tr => this.dispatch(tr),
    })
  }

  get values(): FormValue[] {
    return valuesOf(this.state)
  }

  /** What an attribute of a question is now, or nothing when the question is gone. */
  inQuestion(id: string, name: string): string | undefined {
    return questionWithId(this.state.doc, id)?.node.attrs[name] as string | undefined
  }

  setInQuestion(id: string, name: string, value: string): Transaction | null {
    const question = questionWithId(this.state.doc, id)
    return question && this.state.tr.setNodeAttribute(question.pos, name, value)
  }

  dispatch(tr: Transaction): void {
    const before = this.state.doc
    this.state = this.state.apply(tr)
    this.view.updateState(this.state)
    if (this.state.doc !== before) this.#changed(formFromPaper(this.state.doc, this.#sources))
    this.#redraw()
  }

  /** Does what a button says, with the cursor back on the paper. */
  run(command: Command): void {
    this.view.focus()
    command(this.state, this.view.dispatch, this.view)
  }

  /** Makes a change that is typed in a box beside the paper. The box keeps what is typed in it as
   * it is typed. */
  changeFrom(box: HTMLElement, tr: Transaction | null): void {
    this.boxTypedIn = box
    if (tr) this.dispatch(tr)
    this.boxTypedIn = null
  }

  /** Takes over what the paper is like as it was just printed. */
  show(printed: PrintedPaper): void {
    this.printed = printed
    this.dispatch(showPages(this.state, printed))
  }

  /** Goes to where a question's right answer is typed. */
  goToAnswer(id: string): void {
    const question = questionWithId(this.state.doc, id)
    if (question && questionAt(this.state)?.node.attrs.id !== id) {
      const inside = this.state.doc.resolve(question.pos + 1)
      this.dispatch(this.state.tr.setSelection(Selection.near(inside)))
    }
    this.settings.querySelector<HTMLInputElement>('.right-is')?.select()
  }

  /** Goes to where it is typed what a value can be. */
  goToValue(name: string): void {
    this.settings.querySelector<HTMLElement>(`[data-value="${name}"] .range`)?.focus()
  }
}

const withLastLine = (paper: Node) =>
  endsWithLine(paper) ? paper : paper.copy(paper.content.addToEnd(schema.nodes.paragraph.create()))
