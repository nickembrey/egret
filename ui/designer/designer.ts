/** Where a quiz is written: on the paper itself, set as src/paper prints it, with the tools above
 * it and the question in hand beside it. The page (ui/quiz) saves what is written and asks for the
 * printed paper. What a quiz may hold is in schema.ts. */
import type { QuizForm } from '../../src/quiz/editor/form'
import { OpenQuiz, type PrintedPaper } from './open-quiz'
import { Settings } from './settings'
import { Sheet } from './sheet'
import { Toolbar } from './toolbar'

export interface Designer {
  tools: HTMLElement
  paper: HTMLElement
  settings: HTMLElement
  show(printed: PrintedPaper): void
  destroy(): void
}

/** Makes a designer of a quiz. `changed` hears of each change. */
export function designer(form: QuizForm, changed: (form: QuizForm) => void): Designer {
  const redraw = () => {
    for (const part of [...quiz.parts, settings, toolbar, sheet]) part.refresh()
  }
  const quiz = new OpenQuiz(form, { changed, redraw })
  const settings = new Settings(quiz)
  const toolbar = new Toolbar(quiz)
  const sheet = new Sheet(quiz)
  redraw()
  return {
    tools: toolbar.element,
    paper: sheet.element,
    settings: quiz.settings,
    show: printed => quiz.show(printed),
    destroy: () => quiz.view.destroy(),
  }
}
