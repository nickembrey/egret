/** Things of the page that are dragged to another place on it, and files dropped on it. */
import { type Dragged, type Dropped, memory } from '../memory'

/** Lets an element be dragged, as the thing it stands for. */
export function draggable<Kind extends HTMLElement>(element: Kind, thing: Dragged): Kind {
  element.draggable = true
  element.addEventListener('dragstart', event => {
    event.stopPropagation()
    memory.dragged = thing
    event.dataTransfer!.effectAllowed = 'move'
    event.dataTransfer!.setData('text/plain', '')
  })
  element.addEventListener('dragend', () => {
    memory.dragged = null
  })
  return element
}

/** Lets things of the kinds named be dropped on an element. */
export function takesDragged<Kind extends HTMLElement>(
  element: Kind,
  kinds: Dragged['kind'][],
  take: (thing: Dragged) => unknown,
): Kind {
  const thingOver = () => {
    const { dragged, working } = memory
    return dragged && kinds.includes(dragged.kind) && !working ? dragged : null
  }
  element.addEventListener('dragover', event => {
    if (!thingOver()) return
    event.preventDefault()
    event.stopPropagation()
    element.classList.add('over')
  })
  element.addEventListener('dragleave', event => {
    if (!element.contains(event.relatedTarget as Node | null)) element.classList.remove('over')
  })
  element.addEventListener('drop', event => {
    element.classList.remove('over')
    const thing = thingOver()
    if (!thing) return
    event.preventDefault()
    event.stopPropagation()
    take(thing)
  })
  return element
}

/** Gives files dropped anywhere on the page to the screen on show. On no screen does the browser
 * open one in place of the page, which would lose what is entered. */
export function watchForFiles(): void {
  const hasFiles = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes('Files') ?? false
  const takesFiles = () => memory.screen?.drop !== undefined && !memory.working
  const markPage = (over: boolean) => document.body.classList.toggle('dragging', over)
  addEventListener('dragover', event => {
    if (!hasFiles(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = takesFiles() ? 'copy' : 'none'
    markPage(takesFiles())
  })
  addEventListener('dragleave', event => {
    if (!event.relatedTarget) markPage(false)
  })
  addEventListener('drop', event => {
    if (!hasFiles(event)) return
    event.preventDefault()
    markPage(false)
    // What was dropped can be asked for only now, before anything is waited for.
    const dropped = [...event.dataTransfer!.items].flatMap(item => droppedAs(item) ?? [])
    if (takesFiles()) memory.screen!.drop!(dropped, event.target)
  })
}

function droppedAs(item: DataTransferItem): Dropped | null {
  const entry = item.webkitGetAsEntry()
  return entry?.isDirectory ? entry : item.getAsFile()
}
