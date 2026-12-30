/** A button that does something to the paper. Pressing it leaves the cursor where it is. */
import type { Command, EditorState } from 'prosemirror-state'
import { type Child, h } from '../shared/element'
import type { OpenQuiz, Shown } from './open-quiz'

export interface Tool {
  label: Child
  /** What it does, in words. */
  name: string
  command: Command
  /** Whether what it does is done already where the cursor is. */
  isOn?: (state: EditorState) => boolean
}

export class ToolButton implements Shown {
  readonly element: HTMLButtonElement
  readonly #quiz: OpenQuiz
  readonly #tool: Tool

  constructor(quiz: OpenQuiz, tool: Tool) {
    this.#quiz = quiz
    this.#tool = tool
    this.element = h(
      'button',
      {
        type: 'button',
        title: tool.name,
        'aria-label': tool.name,
        onmousedown: (event: Event) => event.preventDefault(),
        onclick: () => quiz.run(tool.command),
      },
      tool.label,
    )
  }

  refresh(): void {
    const { command, isOn } = this.#tool
    const { state } = this.#quiz
    this.element.disabled = !command(state)
    if (isOn) this.element.setAttribute('aria-pressed', String(isOn(state)))
  }
}
