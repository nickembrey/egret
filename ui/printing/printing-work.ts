/** What is saved from a printing's screen, one thing at a time: while it is, nothing else on the
 * screen can be pressed or changed. What is saved changes only its own place, the counts at the top
 * and each paper's line; nothing else is drawn again, so what is being entered elsewhere stays as
 * it is. */
import type { NamesReport } from '../../src/web/answers/scans'
import { readAgainButton } from '../navigation'
import { type Child, h } from '../shared/element'
import { isOutdated, send } from '../shared/server'
import { attempt } from '../shared/work'
import { counted } from '../shared/wording'
import type { PaperShown, PlacedAnswer, PrintingShown } from './printing-shown'

/** What the instructor said of a paper: its name, or what its answers hold, by their keys. Null
 * takes back what was said of an answer. */
interface Change {
  name?: string
  corrections?: Record<string, string | null>
}

export class PrintingWork {
  /** Everything on the screen that can be pressed or changed. */
  readonly everything = h('fieldset', {
    class: 'all',
    oninput: () => this.tellNotSaved(),
    onchange: () => this.tellNotSaved(),
  })
  /** Says how much is entered on this screen and not saved, for as long as there is any. */
  readonly notSaved = h('p', { class: 'risk', hidden: true })
  /** Says that the screen no longer shows the printing as it is. */
  readonly outdated = h(
    'p',
    { class: 'error', hidden: true },
    'These papers have changed since this page was opened: one was scanned, or an answer was changed elsewhere. ',
    readAgainButton('Show it as it is now'),
  )
  /** The answers set aside from the others that were read the same. Each is entered too: it is out
   * of what their button will say, and nothing of that is saved. */
  readonly #setAside = new Set<string>()
  readonly #watchers: ((view: PrintingShown) => void)[] = []
  /** The fingerprint of the printing as this screen shows it. Everything saved from the screen is
   * sent with it, and Egret makes the change only if the printing still has it, checking and
   * changing in one step. */
  #fingerprint: string

  /** `opened` is the printing as the screen read it when it was opened. */
  constructor(
    readonly code: string,
    readonly opened: PrintingShown,
  ) {
    this.#fingerprint = opened.fingerprint
  }

  async #sendWithFingerprint<Answer>(address: string, change: object): Promise<Answer> {
    return send<Answer>(address, { ...change, fingerprint: this.#fingerprint })
  }

  /** Saves what was said of a paper, and gives the printing as it then is. */
  async save({ number }: PaperShown, change: Change): Promise<PrintingShown> {
    const address = `/api/printings/${this.code}/papers/${number}`
    const view = await this.#sendWithFingerprint<PrintingShown>(address, change)
    this.#fingerprint = view.fingerprint
    return view
  }

  /** Reads the names of the papers that have none, and gives what is to be said of it. */
  async readNames(): Promise<NamesReport> {
    const printings = [this.code]
    const read = await this.#sendWithFingerprint<NamesReport>('/api/names', { printings })
    this.#fingerprint = read.view.fingerprint
    return read
  }

  /** Has what the screen says of the whole printing said again each time something is saved. */
  watch(tell: (view: PrintingShown) => void): void {
    this.#watchers.push(tell)
  }

  show(view: PrintingShown): void {
    for (const tell of this.#watchers) tell(view)
  }

  /** A button's work on this screen; `then` runs once the button is free again. When the printing
   * has changed since the screen read it, by a scan or by something said elsewhere, the screen says
   * so and is held still until it is read again, so that nothing on it is said of what it no longer
   * shows. */
  attempt(said: HTMLElement, action: () => Promise<Child>, then?: () => void) {
    const work = attempt(said, async () => {
      try {
        return await action()
      } catch (error) {
        if (isOutdated(error)) {
          this.outdated.hidden = false
          this.everything.disabled = true
        }
        throw error
      }
    })
    return async (event: Event): Promise<void> => {
      await work(event)
      then?.()
      this.tellNotSaved()
    }
  }

  setAside(placed: PlacedAnswer): void {
    this.#setAside.add(nameOf(placed))
    this.tellNotSaved()
  }

  putBack(placed: PlacedAnswer): void {
    this.#setAside.delete(nameOf(placed))
  }

  /** Counts what is entered and not saved: each answer set aside, each box changed from how the
   * screen set it, and each number or name typed. Leaving the screen drops it, and the line says
   * so. / */
  tellNotSaved(): void {
    const isChanged = (input: HTMLInputElement) =>
      input.type === 'checkbox'
        ? input.checked !== input.defaultChecked
        : input.value !== input.defaultValue
    const changed = [...this.everything.querySelectorAll('input')].filter(isChanged).length
    const count = this.#setAside.size + changed
    const changes = counted(count, 'change is', 'changes are')
    const them = count === 1 ? 'it' : 'them'
    this.notSaved.hidden = !count
    this.notSaved.textContent = `${changes} not saved. Leaving or reloading this page drops ${them}.`
  }
}

const nameOf = ({ paper, answer }: PlacedAnswer): string => `${paper.number}:${answer.key}`
