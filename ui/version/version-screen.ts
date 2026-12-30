/** The screen that says which version of Egret runs and puts another in its place: a branch of the
 * copy of Egret's code on GitHub, or a version kept here. GitHub is asked for nothing until a
 * button here is pressed, and what would be fetched is said before it is. */
import type { UpdaterState } from '../../src/update/updater'
import type { Screen } from '../memory'
import { type Child, h } from '../shared/element'
import { ask } from '../shared/server'
import { branchFinder } from './branch-finder'
import { copyForm } from './copy-form'
import { sayFailure, switchTo } from './switch-version'
import { aboutVersion } from './about-version'

export async function versionScreen(): Promise<Screen> {
  const state = await ask<UpdaterState>('/api/update')
  return {
    nodes: [
      h('p', {}, h('a', { href: '#' }, '← Course')),
      h('h1', {}, 'Version and updates'),
      state.trouble !== '' && h('p', { class: 'error' }, state.trouble),
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, 'Running now'),
        h('div', { class: 'line' }, aboutVersion(state.running)),
      ),
      h('section', { class: 'panel' }, h('h2', {}, 'Update'), updating(state)),
      state.others.length > 0 && otherVersions(state),
    ],
  }
}

function updating({ copy, running }: UpdaterState): Child {
  if (!copy) {
    return [
      h('p', {}, 'Egret has not been told which copy of its code on GitHub to update from.'),
      copyForm(),
    ]
  }
  const address = `github.com/${copy}`
  const link = { href: `https://${address}`, target: '_blank', rel: 'noreferrer' }
  return [
    h('p', {}, 'Updates come from ', h('a', link, address), '.'),
    h(
      'p',
      { class: 'quiet' },
      'Egret fetches the version you choose, builds it beside this one, and starts again with it. That usually takes a minute or two. If anything goes wrong, this version stays. Your quizzes, papers and scans are not changed. If Egret is open in another tab or window, save what you have entered there first.',
    ),
    branchFinder(copy, running.commit),
    h('details', { class: 'read' }, h('summary', {}, 'Use another copy on GitHub'), copyForm()),
  ]
}

const otherVersions = ({ others, previous }: UpdaterState): Child =>
  h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Other versions on this computer'),
    others.map(version => {
      const said = h('div')
      const use = sayFailure(said, () => switchTo(version.id))
      const wasBefore = version.id === previous
      return h(
        'div',
        { class: 'line' },
        h(
          'div',
          {},
          aboutVersion(version),
          wasBefore && h('div', { class: 'quiet' }, 'Used before this one'),
          said,
        ),
        h('button', { onclick: use }, 'Use this version'),
      )
    }),
  )
