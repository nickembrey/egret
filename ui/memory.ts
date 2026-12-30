/** What the page remembers. Everything that changes and belongs to no one screen is here. */
import type { CourseForScreen } from '../src/web/answers/course'
import type { Child } from './shared/element'

/** What the page shows at one address. */
export interface Screen {
  nodes: Child
  /** A wide screen has two columns: the outline and a class, or, with `two`, a paper and what
   * belongs to it. */
  layout?: 'wide' | 'wide two'
  /** Brings up to date, each time the screen is shown, what on it changes by itself. */
  shown?(): unknown
  /** Takes what was dropped on the page, on this element of it. A screen without it takes none. */
  drop?(dropped: Dropped[], on: EventTarget | null): unknown
  /** Called when the page is put out of sight, and may be closed next. */
  hide?(): void
  /** Whether something entered on it is not saved. */
  unsaved?(): boolean
  /** Saves what is yet to be saved. When it cannot, the screen stays. */
  leave?(): Promise<void>
}

/** A file, or a folder, as the browser gives what was dropped. */
export type Dropped = File | FileSystemEntry

/** An address of the page. */
export interface View {
  /** What names one view and no other. */
  name: string
  address: string
}

/** What is being dragged on the page, to put it in another place. */
export interface Dragged {
  kind: 'class' | 'item' | 'quiz' | 'section'
  id: string
}

interface Memory {
  /** The run of Egret this page was opened on, once it has answered. */
  run: string | null
  /** How many buttons' work is under way. While any is, nothing on the page can be pressed. */
  working: number
  /** The view asked for last. */
  view: View | null
  /** The screen on show; null while one is read. */
  screen: Screen | null
  /** The screen of scans, as it was left. */
  scans: Screen | null
  /** The course as last read or saved. What its screens save is sent with its state, and is saved
   * only if the outline is still in that state. */
  course: CourseForScreen | null
  /** The class last opened, which the page's own address leads back to. */
  lastClass: string | null
  /** The one part of the course's screens that is open to change something, by a name of its own.
   * It stays open while what it changes is drawn again. */
  openPart: string | null
  /** The units folded shut in the outline. */
  foldedUnits: Set<string>
  dragged: Dragged | null
}

export const memory: Memory = {
  run: null,
  working: 0,
  view: null,
  screen: null,
  scans: null,
  course: null,
  lastClass: null,
  openPart: null,
  foldedUnits: new Set(),
  dragged: null,
}
