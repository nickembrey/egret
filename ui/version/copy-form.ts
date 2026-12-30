/** Says which copy of Egret's code on GitHub updates come from. */
import { readAgain } from '../navigation'
import { LEFT_ALONE } from '../shared/controls'
import { h } from '../shared/element'
import { send } from '../shared/server'
import { attempt } from '../shared/work'

/** Another copy is used only after its own confirmation: whoever owns it decides what the next
 * update runs here. */
export function copyForm(): HTMLElement {
  const said = h('div')
  const question = h('div')
  const withdraw = () => question.replaceChildren()
  const box = h('input', {
    type: 'text',
    placeholder: 'owner/name',
    'aria-label': 'The copy on GitHub',
    ...LEFT_ALONE,
    oninput: withdraw,
  })
  const ask = attempt(said, () => {
    const copy = box.value.trim()
    if (!copy) throw new Error('Type the copy as owner/name first.')
    question.replaceChildren(confirmation(copy, withdraw))
  })
  return h(
    'div',
    {},
    h('div', { class: 'row' }, box, h('button', { onclick: ask }, 'Continue')),
    said,
    question,
  )
}

function confirmation(copy: string, cancel: () => void): HTMLElement {
  const said = h('div')
  const useIt = attempt(said, async () => {
    await send('/api/update/copy', { copy })
    await readAgain()
  })
  return h(
    'div',
    { class: 'panel' },
    h('p', {}, h('strong', {}, `Take updates from ${copy}?`)),
    h(
      'p',
      {},
      'Whoever can change that copy decides what the next update runs on this computer, where it can read your students’ names and grades. Use it only if you know who that is and trust them.',
    ),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'primary', onclick: useIt }, `Use ${copy}`),
      h('button', { onclick: cancel }, 'Cancel'),
    ),
    said,
  )
}
