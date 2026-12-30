import { inTurn } from '../shared/queue'

/** One thing is changed at a time: a request that changes anything waits for the one before it. So
 * a change that is made only if a thing is still in the state its screen read is checked and made
 * with nothing coming between. */
export const oneChangeAtATime = <T>(change: () => Promise<T>): Promise<T> =>
  inTurn('change', change)

/** Waits for the change in hand, and lets no other begin after it: this run of Egret is about to
 * end. */
export const lastChangeMade = () =>
  new Promise<void>(done => {
    void oneChangeAtATime(() => {
      done()
      return new Promise<never>(() => undefined)
    })
  })
