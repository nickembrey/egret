/** Controls of the course's screens. */
import { type Child, h } from '../shared/element'
import type { CourseScreen } from './course-screen'

/** A list to pick from, which does its work once something is picked. */
export function picker(
  screen: CourseScreen,
  label: string,
  { options, now }: { options: [value: string, said: string][]; now: string },
  then: (value: string) => Promise<void> | void,
): HTMLElement {
  const list = h(
    'select',
    { onchange: () => void screen.tell(() => then(list.value)) },
    options.map(([value, said]) => h('option', { value, selected: value === now }, said)),
  )
  return h('label', {}, `${label} `, list)
}

/** The buttons that move something up or down among its like. */
export function upDownButtons(
  screen: CourseScreen,
  then: (by: 1 | -1) => Promise<void> | void,
): Child {
  const button = (label: string, sign: string, by: 1 | -1) =>
    h(
      'button',
      { 'aria-label': label, title: label, onclick: () => void screen.tell(() => then(by)) },
      sign,
    )
  return [button('Move up', '↑', -1), button('Move down', '↓', 1)]
}

/** Things as a picker lists them, by their ids, each with its number. */
export const numbered = (things: { id: string; title: string }[]): [string, string][] =>
  things.map(({ id, title }, place) => [id, `${place + 1} ${title}`])
