import { refuse } from './shared/errors'
import { inTurn } from './shared/queue'

export interface Answer {
  status?: number
  type?: string
  body: string | Buffer
}
export const json = (value: unknown): Answer => ({
  type: 'application/json',
  body: JSON.stringify(value),
})

/** The most bytes that an uploaded file may have. */
export const LARGEST_UPLOAD = 400_000_000

/** What is asked of the page's server: by what method, and what is sent with it, up to a number of
 * bytes. */
export interface Asked {
  method: string
  body(limit: number): Promise<Buffer>
}

/** The object a request sends. */
export async function input(request: Asked): Promise<Record<string, unknown>> {
  const sent: unknown = JSON.parse((await request.body(5_000_000)).toString('utf8') || '{}')
  return (
    typeof sent === 'object' && sent !== null && !Array.isArray(sent)
      ? sent
      : refuse('send an object')
  ) as Record<string, unknown>
}

/** One thing is changed at a time: a request that changes anything waits for the one before it. So
 * a change that is made only if a thing is still in the state its screen read is checked and made
 * with nothing coming between. */
export const oneChangeAtATime = <T>(change: () => Promise<T>): Promise<T> =>
  inTurn('change', change)
