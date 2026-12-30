/** Puts another version of Egret in the place of the one that runs. */
import { messageOf } from '../../src/shared/errors'
import { memory } from '../memory'
import { type Child, h } from '../shared/element'
import { answeringRun, send } from '../shared/server'
import { attempt } from '../shared/work'

/** Does what puts another version in this one's place. When it fails, that is said in a sentence,
 * with what the failing program printed behind it for whoever wrote that version. */
export const sayFailure = (said: HTMLElement, action: () => Promise<Child>) =>
  attempt(said, async () => {
    try {
      return await action()
    } catch (error) {
      const [why, ...printed] = messageOf(error).split('\n')
      return [h('p', { class: 'error' }, why), printed.length > 0 && inFull(printed)]
    }
  })

const inFull = (printed: string[]): Child =>
  h(
    'details',
    {},
    h('summary', {}, 'What went wrong, in full'),
    h('p', { class: 'error quiet printed' }, printed.join('\n')),
  )

const TIMES_ASKED = 180
const BETWEEN_ASKING = 500

/** Starts the other version, and opens this page again once a new run answers at its address. That
 * run is the version before when the other did not open; the screen then says so. */
export async function switchTo(version: string): Promise<never> {
  const before = memory.run
  await send('/api/update/switch', { to: version })
  for (let times = 0; times < TIMES_ASKED; times++) {
    await new Promise(resolve => setTimeout(resolve, BETWEEN_ASKING))
    const now = await answeringRun()
    if (now !== null && now !== before) {
      location.reload()
      // Nothing more is done on this page, which is on its way out.
      return new Promise<never>(() => {})
    }
  }
  throw new Error(
    'Egret has not come back. Look in the window it was started from, start it again there, and open this page again.',
  )
}
