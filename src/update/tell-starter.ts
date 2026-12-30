/** How a running version speaks to the starter. */
import type { ToStarter } from './starter'

/** Tells the starter something, when this program runs under it. */
export const tellStarter = (told: ToStarter): Promise<void> =>
  new Promise(done => {
    if (process.send) process.send(told, () => done())
    else done()
  })
