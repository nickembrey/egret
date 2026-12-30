/** Controls that more than one screen has. */
import { type Child, h } from './element'
import { type Action, attempt } from './work'

/** For a box a student's name or answer is typed in: the browser is asked to leave what is typed
 * alone. Its spelling check, which in some browsers sends the text to the browser's maker, its
 * completion and its correction are off. */
export const LEFT_ALONE = {
  spellcheck: 'false',
  autocomplete: 'off',
  autocorrect: 'off',
  autocapitalize: 'off',
}

/** A button that asks once more, in the page, before it does what cannot be taken back with a
 * press. */
export function buttonThatAsks(
  label: string,
  { question, yes, no = 'Keep it' }: { question: string; yes: string; no?: string },
  action: Action,
): HTMLElement {
  const said = h('span')
  const go = h('button', { onclick: attempt(said, action) }, yes)
  const ask = () => {
    first.hidden = true
    asked.hidden = false
    go.focus()
  }
  const cancel = () => {
    asked.hidden = true
    first.hidden = false
    first.focus()
  }
  const first = h('button', { class: 'plain', onclick: ask }, label)
  const asked = h(
    'span',
    { class: 'row', hidden: true },
    h('span', {}, question),
    go,
    h('button', { class: 'plain', onclick: cancel }, no),
  )
  return h('span', { class: 'row' }, first, asked, said)
}

/** A line to type a name in, with its button. */
export function nameForm(
  label: string,
  button: string,
  action: (name: string) => Child | Promise<Child>,
  { value = '', takesCursor = true }: { value?: string; takesCursor?: boolean } = {},
): HTMLElement {
  const input = h('input', {
    type: 'text',
    value,
    maxlength: 200,
    'aria-label': label,
    placeholder: label,
    'data-first': takesCursor,
  })
  const said = h('span')
  const submit = attempt(said, () => {
    const name = input.value.trim()
    if (!name) throw new Error('Type a name first.')
    return action(name)
  })
  return h(
    'form',
    { class: 'row', onsubmit: submit },
    input,
    h('button', { class: 'primary' }, button),
    said,
  )
}
