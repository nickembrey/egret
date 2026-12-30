/** Does what a button is pressed for. */
import { messageOf } from '../../src/shared/errors'
import { memory } from '../memory'
import { type Child, nodesIn } from './element'

export type Action = () => Child | Promise<Child>

/** Runs a button's work, and says what came of it in `said`, which stands beside the button:
 * nothing while it runs, then the error, or what `action` gives to show. While it runs nothing on
 * the page can be pressed, followed or opened: one thing is done at a time. */
export function attempt(said: HTMLElement, action: Action) {
  return async (event?: Event): Promise<void> => {
    event?.preventDefault()
    const pressed = event?.currentTarget
    const button = pressed instanceof HTMLButtonElement ? pressed : null
    if (button) button.disabled = true
    memory.working++
    document.body.inert = true
    said.replaceChildren()
    said.className = ''
    try {
      said.replaceChildren(...nodesIn(await action()))
    } catch (error) {
      sayError(said, error)
    } finally {
      if (button) button.disabled = false
      memory.working--
      if (!memory.working) document.body.inert = false
    }
  }
}

export function sayError(said: HTMLElement, error: unknown): void {
  said.className = 'error'
  said.textContent = messageOf(error)
}
