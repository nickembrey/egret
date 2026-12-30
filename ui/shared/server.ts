/** Asks Egret, which runs on this computer, and sends it what the page changes. */
import { memory } from '../memory'

/** An answer that says no, and why. */
class RefusedRequest extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** Whether something was not saved because it has been changed elsewhere since the screen read it.
 */
export const isOutdated = (error: unknown): boolean =>
  error instanceof RefusedRequest && error.status === 409

/** The run of Egret that answers at this address; null when none does. */
export async function answeringRun(): Promise<string | null> {
  try {
    const response = await fetch('/api/run')
    const { run } = (await response.json()) as { run?: unknown }
    return response.ok && typeof run === 'string' ? run : null
  } catch {
    return null
  }
}

/** Before anything else is asked for or sent, the page asks which run is answering, and goes on
 * only when it is the one it was opened on. Egret started again, perhaps on another folder, is not
 * the one this page shows. */
export async function requireSameRun(): Promise<void> {
  const run = await answeringRun()
  if (run === null || (memory.run !== null && run !== memory.run)) {
    throw new Error(
      'Egret is not answering here as it was when this page was opened: it has been stopped or started again. Open the page again.',
    )
  }
  memory.run = run
}

export async function ask<Answer>(path: string, options: RequestInit = {}): Promise<Answer> {
  await requireSameRun()
  const response = await fetch(path, { ...options, headers: { 'x-egret': memory.run! } })
  const text = await response.text()
  if (!response.ok) throw new RefusedRequest(errorIn(text), response.status)
  return JSON.parse(text) as Answer
}

function errorIn(text: string): string {
  try {
    return (JSON.parse(text) as { error?: string }).error || text
  } catch {
    return text
  }
}

export const send = <Answer>(path: string, value: unknown): Promise<Answer> =>
  ask(path, { method: 'POST', body: JSON.stringify(value) })

export const upload = <Answer>(path: string, file: File): Promise<Answer> =>
  ask(path, { method: 'POST', body: file })

/** The address of something to open or save, naming the run this page was opened on. */
export const addressOfFile = (path: string): string => `${path}?run=${memory.run}`
