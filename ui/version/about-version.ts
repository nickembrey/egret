/** A version, in the words its screen has for it. */
import type { Version } from '../../src/update/version-info'
import { h } from '../shared/element'

export function aboutVersion({
  copy,
  branch,
  commit,
  title,
  committed,
}: Omit<Version, 'id'>): HTMLElement {
  const name = branch ? `${branch} of ${copy}` : 'The version first installed here'
  const day = committed && new Date(committed).toLocaleDateString([], { dateStyle: 'medium' })
  const about = day ? ` of ${day}: ${title}` : ''
  return h(
    'div',
    {},
    h('div', { class: 'title' }, name),
    commit !== null && h('div', { class: 'quiet' }, `Commit ${commit.slice(0, 7)}${about}`),
  )
}
