/** The pictures of a paper's boxes, cut from its scan. */
import { h } from '../shared/element'
import { addressOfFile } from '../shared/server'

export interface Cut {
  /** The printing and the paper it is of. */
  code: string
  paper: number
  /** The picture's name. */
  file: string
  /** The scan the screen read of; null when that page has not been scanned. */
  scan: string | null
  /** What it shows, in words. */
  shows: string
}

/** A picture of a paper, asked for by its scan: it is given only while its page has not been
 * scanned again, so a picture is never shown beside a reading of another scan. What cannot be shown
 * says so. / */
export function pictureOf({ code, paper, file, scan, shows }: Cut): HTMLElement {
  if (scan === null) {
    return h('div', { class: 'quiet' }, 'No picture: this page has not been scanned.')
  }
  const path = `/files/printings/${code}/crops/${paper}/${encodeURIComponent(file)}`
  const image: HTMLImageElement = h('img', {
    src: `${addressOfFile(path)}&scan=${encodeURIComponent(scan)}`,
    alt: shows,
    loading: 'lazy',
    onerror: () => image.replaceWith(cannotShow()),
  })
  return image
}

const cannotShow = (): HTMLElement =>
  h(
    'div',
    { class: 'error' },
    'This picture cannot be shown: its page has been scanned again since this page was opened, or the picture could not be had. Reload to see it as it is now.',
  )

/** Higher than this, a picture is first shown in part. */
const TALL = 420

/** The handwriting. A picture much taller than most, as of the last question on a page, which takes
 * in the paper below it, is first shown in part, with a button for the rest. */
export function handwriting(cut: Cut): HTMLElement {
  const image = pictureOf(cut)
  const box = h('div', { class: 'seen' }, image)
  const shorten = () => {
    if (image.offsetHeight < TALL) return
    const part = h('div', { class: 'short' })
    image.replaceWith(part)
    part.append(image)
    const showRest = () => {
      part.className = ''
      more.remove()
    }
    const more = h('button', { class: 'plain', onclick: showRest }, 'Show the rest of this picture')
    box.append(more)
  }
  image.addEventListener('load', shorten, { once: true })
  return box
}
