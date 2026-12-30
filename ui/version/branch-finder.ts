/** Finds a version to update to: the newest of a branch of the copy on GitHub. */
import type { Branch, Commit } from '../../src/update/github'
import type { UpdaterState } from '../../src/update/updater'
import { type Child, h, nodesIn } from '../shared/element'
import { ask, send } from '../shared/server'
import { attempt } from '../shared/work'
import { aboutVersion } from './about-version'
import { sayFailure, switchTo } from './switch-version'

/** `running` is the commit of the version that runs, when that is known. */
export function branchFinder(copy: string, running: string | null): Child {
  const said = h('div')
  const found = h('div')
  const look = attempt(said, async () => {
    found.replaceChildren()
    const branches = await send<Branch[]>('/api/update/branches', {})
    if (!branches.length) throw new Error('That copy has no branches.')
    found.replaceChildren(...nodesIn(branchChoice(copy, branches, running)))
  })
  return [h('button', { onclick: look }, 'See its branches'), said, found]
}

function branchChoice(copy: string, branches: Branch[], running: string | null): Child {
  const offer = h('div')
  const said = h('div')
  const describe = (branch: string) =>
    attempt(said, async () => {
      const newest = await send<Commit>('/api/update/newest', { branch })
      if (newest.commit === running) {
        return h('p', {}, 'This is the version that is running.')
      }
      offer.replaceChildren(...nodesIn(updateOffer(copy, branch, newest)))
    })()
  const choice = h(
    'select',
    {
      'aria-label': 'Branch',
      onchange: () => {
        offer.replaceChildren()
        if (choice.value) void describe(choice.value)
      },
    },
    h('option', { value: '' }, 'Choose a branch'),
    branches.map(({ name, commit }) =>
      h('option', { value: name }, name, commit === running && ' (running now)'),
    ),
  )
  return [h('p', {}, choice), offer, said]
}

/** Says what the newest version of a branch is, with the button that puts it in this one's place.
 */
function updateOffer(copy: string, branch: string, newest: Commit): Child {
  const step = h('p', { class: 'quiet', role: 'status' })
  const said = h('div')
  const update = sayFailure(said, async () => {
    try {
      await tellSteps(step, () =>
        send('/api/update/prepare', { copy, branch, commit: newest.commit }),
      )
      step.textContent = 'Starting it…'
      return await switchTo(newest.commit)
    } finally {
      step.textContent = ''
    }
  })
  return [
    h(
      'div',
      { class: 'line' },
      aboutVersion({ copy, branch, ...newest }),
      h('button', { class: 'primary', onclick: update }, 'Update to this version'),
    ),
    step,
    said,
  ]
}

const BETWEEN_STEPS = 700

/** While a version is made, says in `step` what is being done for it. */
async function tellSteps(step: HTMLElement, make: () => Promise<unknown>): Promise<void> {
  const tell = async () => {
    const { step: now } = await ask<UpdaterState>('/api/update')
    step.textContent = now ? `${now}…` : ''
  }
  const telling = setInterval(() => void tell().catch(() => {}), BETWEEN_STEPS)
  try {
    await make()
  } finally {
    clearInterval(telling)
    step.textContent = ''
  }
}
