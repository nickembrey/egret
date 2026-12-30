/** The numbers the reader read but was not sure of, in groups by what it read. The instructor looks
 * over a group beside each paper's right answer, takes the tick off any that say something else,
 * and says of the rest in one step that they say what was read. Each is recorded as that answer's
 * own correction, and then stands in its place as a card. */
import { h } from '../shared/element'
import { answerCard, besideRightAnswer } from './answer-card'
import { sureness } from './answer-words'
import {
  type PaperShown,
  type PlacedAnswer,
  type PrintingShown,
  sameAnswerIn,
} from './printing-shown'
import type { PrintingWork } from './printing-work'

export function checkSheet(work: PrintingWork, answers: PlacedAnswer[]): HTMLElement[] {
  const groups = new Map<string, PlacedAnswer[]>()
  for (const placed of answers) {
    const { text } = placed.answer.reading!
    groups.set(text, [...(groups.get(text) ?? []), placed])
  }
  return [...groups]
    .sort(([one], [other]) => Number(one) - Number(other) || one.localeCompare(other))
    .map(([text, members]) => new Group(work, text, members).element)
}

/** An answer of a group, with the box that says it is one of those to confirm. */
interface Tile {
  placed: PlacedAnswer
  box: HTMLInputElement
  element: HTMLElement
}

class Group {
  readonly element: HTMLElement
  /** The answers still in the group: one that was confirmed, or set aside, has left it. */
  #tiles: Tile[]
  readonly #count = h('span', { class: 'quiet' })
  readonly #confirm: HTMLButtonElement

  constructor(
    readonly work: PrintingWork,
    readonly text: string,
    members: PlacedAnswer[],
  ) {
    const said = h('span')
    this.#confirm = h(
      'button',
      {
        class: 'primary',
        onclick: work.attempt(
          said,
          () => this.#confirmTicked(),
          () => this.#tellCount(),
        ),
      },
      members.length === 1 ? `It says ${text}` : `The ticked ones say ${text}`,
    )
    // Those whose reading the quiz's rules grade as wrong come first: there a slip of the eye would
    // cost a student.
    this.#tiles = [...members]
      .sort((one, other) => Number(isRight(one)) - Number(isRight(other)))
      .map(placed => this.#tile(placed))
    this.element = h(
      'div',
      {},
      h(
        'div',
        { class: 'row group' },
        h('span', {}, 'Egret read ', h('strong', {}, text)),
        this.#count,
        this.#confirm,
        said,
      ),
      h(
        'div',
        { class: 'sheet' },
        this.#tiles.map(({ element }) => element),
      ),
    )
    this.#tellCount()
  }

  /** The button can be pressed only while a tile of the group is ticked; a group with no tile left
   * has none. */
  #tellCount(): void {
    const all = this.#tiles.length
    const ticked = this.#tiles.filter(({ box }) => box.checked).length
    this.#count.textContent = all ? `${ticked} of ${all} ticked` : 'none left here'
    this.#confirm.disabled = !ticked
    this.#confirm.hidden = !all
  }

  #tile(placed: PlacedAnswer): Tile {
    const { paper, answer } = placed
    const box = h('input', {
      type: 'checkbox',
      checked: true,
      onchange: () => {
        element.classList.toggle('off', !box.checked)
        this.#tellCount()
      },
    })
    const [status, says] = isRight(placed)
      ? ['status-correct', 'would be right']
      : ['status-wrong', 'would be wrong']
    const element: HTMLElement = h(
      'div',
      { class: 'tile' },
      h(
        'label',
        { class: 'row' },
        box,
        h('span', {}, `Paper ${paper.label}`),
        h('span', { class: `tag ${status}` }, says),
      ),
      h('div', { class: 'quiet' }, answer.prompt),
      besideRightAnswer(this.work, placed),
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'quiet' }, sureness(answer.reading!)),
        h('button', { onclick: () => this.#setAside(tile) }, 'Something else'),
      ),
    )
    const tile: Tile = { placed, box, element }
    return tile
  }

  /** Said to be something else, an answer leaves the group and is said by itself. */
  #setAside(tile: Tile): void {
    this.#leave([tile])
    tile.element.replaceWith(answerCard(this.work, tile.placed))
    this.#tellCount()
    this.work.setAside(tile.placed)
  }

  #leave(gone: Tile[]): void {
    this.#tiles = this.#tiles.filter(tile => !gone.includes(tile))
  }

  /** Saves the answers ticked paper by paper, each sent with the fingerprint that the one before it
   * left. */
  async #confirmTicked(): Promise<void> {
    const ticked = this.#tiles.filter(({ box }) => box.checked)
    let view: PrintingShown = this.work.opened
    for (const [paper, keys] of keysByPaper(ticked)) {
      const corrections = Object.fromEntries(keys.map(key => [key, this.text]))
      view = await this.work.save(paper, { corrections })
    }
    this.work.show(view)
    this.#leave(ticked)
    for (const { placed, element } of ticked) {
      element.replaceWith(answerCard(this.work, sameAnswerIn(view, placed)))
    }
  }
}

const isRight = ({ answer }: PlacedAnswer): boolean => answer.readRight === true

function keysByPaper(tiles: Tile[]): Map<PaperShown, string[]> {
  const keys = new Map<PaperShown, string[]>()
  for (const { placed } of tiles) {
    const { paper, answer } = placed
    keys.set(paper, [...(keys.get(paper) ?? []), answer.key])
  }
  return keys
}
