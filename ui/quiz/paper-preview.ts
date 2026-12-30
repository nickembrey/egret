/** One paper of a quiz as it is printed, drawn again as the quiz is written. */
import type { Preview } from '../../src/course/preview'
import { messageOf } from '../../src/shared/errors'
import { h } from '../shared/element'
import { send } from '../shared/server'
import { counted } from '../shared/wording'
import { type Draft, draftToSend, drawsNumbers } from './draft'

export class PaperPreview {
  /** Says why the paper cannot be printed as the quiz is now written. */
  readonly problem = h('p', { class: 'note', role: 'status', hidden: true })
  /** The pages as they are printed, under the right answers. */
  readonly pages: HTMLElement
  readonly otherNumbers = h(
    'button',
    {
      onclick: () => {
        this.#seed++
        void this.draw()
      },
    },
    'Try other numbers',
  )
  readonly #answers = h('p', { class: 'quiet' }, 'Drawing the paper…')
  readonly #pictures = h('div', { class: 'pictures' })
  readonly #address: string
  readonly #draft: Draft
  readonly #whenDrawn: (preview: Preview) => void
  /** Papers of the same seed get the same numbers. */
  #seed = Math.floor(Math.random() * 1e6)
  #timesAsked = 0
  #hasPages = false

  constructor(address: string, draft: Draft, whenDrawn: (preview: Preview) => void) {
    this.#address = `${address}/preview`
    this.#draft = draft
    this.#whenDrawn = whenDrawn
    this.pages = h('div', { hidden: true }, this.#answers, this.#pictures)
  }

  /** Of two askings under way the later is the one shown. */
  async draw(): Promise<void> {
    const mine = ++this.#timesAsked
    const preview = await this.#ask()
    if (mine !== this.#timesAsked) return
    this.problem.hidden = !preview.problem
    this.problem.textContent = preview.problem ?? ''
    this.#whenDrawn(preview)
    this.#show(preview)
    // Numbers can only be tried where papers draw any.
    this.otherNumbers.hidden = !drawsNumbers(this.#draft)
  }

  /** Shows nothing more, also not what is still being asked for. */
  stop(): void {
    this.#timesAsked++
  }

  async #ask(): Promise<Preview> {
    try {
      return await send<Preview>(this.#address, { ...draftToSend(this.#draft), seed: this.#seed })
    } catch (error) {
      return {
        problem: messageOf(error),
        pages: [],
        points: 0,
        answers: [],
        values: {},
        right: {},
        blocks: 0,
        turns: [],
      }
    }
  }

  /** A paper stays in sight, dimmed, while what is written cannot be printed. */
  #show(preview: Preview): void {
    const { pages, answers } = preview
    this.#pictures.classList.toggle('old', !pages.length)
    if (pages.length) {
      this.#hasPages = true
      this.#pictures.replaceChildren(...pagesOf(preview))
      this.#answers.replaceChildren(
        h('strong', {}, 'Right answers on this paper: '),
        answers.map(({ answer }, index) => `${index + 1}. ${answer}`).join(' · '),
      )
    } else if (!this.#hasPages) {
      this.#answers.textContent = 'The paper shows here once it can be printed.'
    }
  }
}

const pagesOf = ({ pages, points: all }: Preview): HTMLElement[] =>
  pages.map(({ picture, points }, index) => {
    const number = index + 1
    const worth = counted(points, 'point', 'points')
    return h(
      'figure',
      {},
      h('img', { alt: `Page ${number} of a paper of this quiz as it is printed`, src: picture }),
      h(
        'figcaption',
        { class: 'quiet' },
        `Page ${number} of ${pages.length} · ${worth} on this page, ${all} in all`,
      ),
    )
  })
