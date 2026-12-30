/** Shows the screen that the page's address asks for. */
import { messageOf } from '../src/shared/errors'
import { forgetLastClassIfGone, isFolderShown, readCourse } from './course/course-now'
import { memory, type Screen, type View } from './memory'
import { type Child, h, nodesIn } from './shared/element'
import { requireSameRun } from './shared/server'

/** The screens at the addresses that begin with one word. */
interface Place {
  /** The link of the header that they belong under. */
  tab?: 'to-course' | 'to-scans'
  /** They are drawn from the course as last read, so nothing is waited for on the way from one to
   * another. */
  isOfCourse?: true
  /** The screen of scans, once read, is kept as it is, with all that is entered on it, and shown as
   * it was when it is come back to. Only its own button reads it anew. */
  isKept?: true
  /** Reads the screen; `asked` is what stands behind the word in the address. */
  read(asked: string): Promise<Screen>
}

/** The places by the first word of their address: `''` is the page's own address. */
type Places = Record<string, Place>

let places: Places = {}

const app = document.getElementById('app')!

export function startNavigation(all: Places): void {
  places = all
  // A page put out of sight may be closed next, so what is yet to be saved is saved then.
  addEventListener('visibilitychange', () => {
    if (document.hidden) memory.screen?.hide?.()
  })
  // While something is not saved yet, the browser asks before it closes the page.
  addEventListener('beforeunload', event => {
    if (memory.screen?.unsaved?.()) event.preventDefault()
  })
  addEventListener('hashchange', () => void show())
  void show()
}

/** Reads the screen on show anew. What is entered on it and not saved is cleared by that. */
export const readAgain = (): Promise<void> => show(true)

export const readAgainButton = (label: string): HTMLElement =>
  h(
    'button',
    {
      class: 'plain',
      onclick: () => void readAgain(),
      title: 'What is entered on this screen is cleared.',
    },
    label,
  )

interface PlaceAsked extends View {
  place: Place
  asked: string
}

function placeAsked(): PlaceAsked {
  const address = location.hash
  const [word = '', ...rest] = address.slice(1).split('/')
  const at = (first: string, asked: string) => ({
    name: `${first}/${asked}`,
    address,
    place: places[first]!,
    asked,
  })
  if (word === '' && memory.lastClass) return at('c', memory.lastClass)
  return Object.hasOwn(places, word) ? at(word, rest.join('/')) : at('q', '')
}

/** While a screen is read the page says so. One still being read when another is asked for is not
 * shown. */
async function show(anew = false): Promise<void> {
  forgetLastClassIfGone()
  const view = placeAsked()
  if (view.name === memory.view?.name && !anew) return
  const before = memory.view
  memory.view = view
  const isAskedStill = () => memory.view === view
  if (!(await leaveScreen())) {
    if (isAskedStill()) stayAt(before)
    return
  }
  if (!isAskedStill()) return
  memory.screen = null
  // The kept screen is of the run it was read on. When that run no longer answers, it is not shown.
  if (view.place.isKept && memory.scans && (anew || !(await isSameRun()))) memory.scans = null
  if (!isAskedStill()) return
  markTab(view.place)
  const screen = (view.place.isKept && memory.scans) || (await readScreen(view, anew))
  if (!isAskedStill()) return
  memory.screen = screen
  app.className = screen.layout ?? ''
  app.replaceChildren(...nodesIn(screen.nodes))
  void screen.shown?.()
}

/** What a screen has yet to save it saves as it is left. When that fails, the screen stays and says
 * why. */
async function leaveScreen(): Promise<boolean> {
  try {
    await memory.screen?.leave?.()
    return true
  } catch {
    return false
  }
}

function stayAt(view: View | null): void {
  memory.view = view
  history.replaceState(null, '', view?.address || '#')
}

const isSameRun = (): Promise<boolean> =>
  requireSameRun().then(
    () => true,
    () => false,
  )

function markTab({ tab }: Place): void {
  for (const id of ['to-course', 'to-scans']) {
    const link = document.getElementById(id)!
    if (id === tab) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
}

async function readScreen({ place, asked }: PlaceAsked, anew: boolean): Promise<Screen> {
  if (!place.isOfCourse || !memory.course || anew) {
    app.className = ''
    app.replaceChildren(h('p', { class: 'quiet' }, 'Reading…'))
  }
  if (anew) memory.course = null
  try {
    if (!place.isOfCourse && !isFolderShown()) await readCourse().catch(() => {})
    const screen = await place.read(asked)
    if (place.isKept) memory.scans = screen
    return screen
  } catch (error) {
    return { nodes: whyNotRead(error) }
  }
}

const whyNotRead = (error: unknown): Child => [
  h('p', { class: 'error' }, messageOf(error)),
  h(
    'p',
    { class: 'row' },
    h('a', { href: '#q' }, 'All quizzes'),
    h('a', { href: '#s' }, 'Scans and grades'),
    h('button', { onclick: () => void readAgain() }, 'Read it again'),
  ),
]
