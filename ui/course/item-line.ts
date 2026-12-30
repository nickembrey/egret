/** A thing of a class, or a quiz of the list, on a line of its own. */
import { memory } from '../memory'
import { type Child, h } from '../shared/element'
import { counted, shortDay } from '../shared/wording'
import { addressOfQuiz, quizCalled, readCourse } from './course-now'
import type { CourseScreen } from './course-screen'
import { makePapersRow } from './make-papers'

interface Line {
  /** What names the line among the others on the screen. */
  key: string
  /** What kind of thing it is, in a word. */
  tag: string
  name: Child
  about?: Child
  buttons?: Child
  /** What else can be done with it, once that is asked for. */
  menu: () => Child
  under?: Child
}

export function itemLine(screen: CourseScreen, line: Line): HTMLElement {
  const part = `more-${line.key}`
  const isOpen = memory.openPart === part
  const more = h(
    'button',
    {
      class: 'dots',
      'aria-expanded': String(isOpen),
      'aria-label': 'Move, rename or remove',
      title: 'Move, rename or remove',
      onclick: () => screen.toggle(part),
    },
    '⋯',
  )
  return h(
    'div',
    { class: 'thing' },
    h('span', { class: 'kind' }, line.tag),
    h('div', { class: 'what' }, line.name, h('small', {}, line.about)),
    h('div', { class: 'row' }, line.buttons, more),
    line.under,
    isOpen && h('div', { class: 'under row' }, line.menu()),
  )
}

/** A quiz's line: what it is, its editor and the making of its papers. `where` says which classes
 * it is in. */
export function quizLine(
  screen: CourseScreen,
  { key, slug, menu, where }: { key: string; slug: string; menu: () => Child; where?: string },
): HTMLElement {
  const quiz = quizCalled(slug)
  if (!quiz) {
    const gone = `The quiz ${slug} is no longer in the folder`
    return itemLine(screen, { key, tag: 'Quiz', name: h('span', { class: 'error' }, gone), menu })
  }
  const editor = addressOfQuiz(slug)
  const part = `print-${key}`
  const isPrinting = memory.openPart === part
  const make = {
    class: 'primary',
    'aria-expanded': String(isPrinting),
    onclick: () => screen.toggle(part),
  }
  return itemLine(screen, {
    key,
    tag: 'Quiz',
    name: h('a', { href: editor }, quiz.title),
    about: [
      quizFacts(slug, where),
      quiz.error !== undefined && h('span', { class: 'error' }, ` ${quiz.error}`),
    ],
    buttons: [
      h('a', { class: 'button', href: editor }, 'Edit'),
      quiz.error === undefined && h('button', make, 'Make papers'),
    ],
    menu,
    under: isPrinting && h('div', { class: 'under' }, makePapersRow(slug, { after: readCourse })),
  })
}

function quizFacts(slug: string, where?: string): string {
  const { error, questions = 0, points = 0, randomized, made } = quizCalled(slug)!
  const facts = [
    ...(error === undefined
      ? [counted(questions, 'question', 'questions'), counted(points, 'point', 'points')]
      : []),
    ...(randomized ? ['each paper gets its own numbers'] : []),
    made
      ? `${counted(made.papers, 'paper', 'papers')} made, last on ${shortDay(made.at)}`
      : 'not used yet',
    ...(where ? [where] : []),
  ]
  return facts.join(' · ')
}
