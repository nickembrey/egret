/** Each paper on a line of its own: its name, what each answer came to and its points. */
import { h } from '../shared/element'
import { counted } from '../shared/wording'
import { answerCard } from './answer-card'
import { MARKS, pointsInWords } from './answer-words'
import { type NamePlaces, needsName } from './name-places'
import { isToCheck, type PaperShown, type PrintingShown } from './printing-shown'
import type { PrintingWork } from './printing-work'

/** The parts of a paper's line that something saved may change. */
interface Line {
  who: HTMLElement
  marks: HTMLElement
  points: HTMLElement
}

export class PaperLines {
  /** How the printing stands, over its papers. */
  readonly facts = h('div', { class: 'facts' })
  readonly #work: PrintingWork
  readonly #lines = new Map<number, Line>()

  constructor(work: PrintingWork) {
    this.#work = work
    work.watch(view => this.#show(view))
  }

  #show({ papers }: PrintingShown): void {
    for (const paper of papers) {
      const line = this.#lines.get(paper.number)
      line?.points.replaceChildren(pointsInWords(paper))
      line?.marks.replaceChildren(...marksOf(paper))
    }
    this.facts.replaceChildren(...factsOf(papers))
  }

  sayName({ number }: PaperShown, name: string): void {
    this.#lines.get(number)!.who.textContent = name
  }

  /** Opened, a paper shows its answers that were not waiting when the screen was read; those that
   * were stand above, to be checked. */
  line(paper: PaperShown, names: NamePlaces): HTMLElement {
    const line = {
      who: h('span', {}, paper.name || 'No name yet'),
      marks: h('div', { class: 'marks' }),
      points: h('span', { class: 'points' }),
    }
    this.#lines.set(paper.number, line)
    const answers = paper.answers.filter(
      answer => !isToCheck(answer) && answer.status !== 'missing',
    )
    return h(
      'details',
      { class: 'paper' },
      h(
        'summary',
        {},
        h('span', { class: 'who' }, line.who, h('span', { class: 'quiet' }, paper.label)),
        line.marks,
        line.points,
      ),
      h(
        'div',
        { class: 'inside' },
        !needsName(paper) && names.place(paper),
        waitingAbove(paper.answers.filter(isToCheck).length),
        paper.unscanned.length > 0 &&
          h('p', { class: 'quiet' }, `Not scanned: page ${paper.unscanned.join(', ')}.`),
        answers.map(answer => answerCard(this.#work, { paper, answer }, false)),
      ),
    )
  }
}

function waitingAbove(count: number): HTMLElement | null {
  if (!count) return null
  const answers = counted(count, 'answer', 'answers')
  const are = count === 1 ? 'is' : 'are'
  return h(
    'p',
    { class: 'quiet' },
    `${answers} of this paper ${are} in the list at the top of this page.`,
  )
}

/** What stands for each answer, in the order they are printed; its question and what it says are
 * its title. */
const marksOf = (paper: PaperShown): HTMLElement[] =>
  paper.answers.map(({ status, prompt }) => {
    const [sign, says] = MARKS[status]
    const title = `${prompt}: ${says}`
    return h(
      'span',
      { class: `mark status-${status}`, role: 'img', title, 'aria-label': title },
      sign,
    )
  })

function factsOf(papers: PaperShown[]): HTMLElement[] {
  const scanned = papers.filter(paper => paper.scanned)
  const partly = scanned.filter(paper => paper.unscanned.length).length
  const toCheck = scanned.flatMap(paper => paper.answers.filter(isToCheck)).length
  const named = scanned.filter(paper => paper.name).length
  const fact = (value: string | number, says: string) => h('div', {}, h('strong', {}, value), says)
  return [
    fact(`${scanned.length} of ${papers.length}`, `scanned${partly ? `, ${partly} in part` : ''}`),
    fact(toCheck, 'still to check'),
    fact(named, 'with a name'),
  ]
}
