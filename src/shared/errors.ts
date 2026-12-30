/** What Egret refuses, and what is said of an error. */

/** A request that Egret refuses, with the HTTP status its page is answered with. */
export class Refusal extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

export const refuse = (message: string, status = 400): never => {
  throw new Refusal(message, status)
}

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Whether an error says that a file or folder is not there. */
export const isNotThere = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === 'ENOENT'

/** What Praxis's own checks say is wrong with a quiz's values, a line each, in place of the list
 * they throw. */
export function readableError(error: unknown): Error {
  const { issues } = error as { issues?: Array<{ message: string }> }
  if (Array.isArray(issues)) return new Error(issues.map(issue => issue.message).join('; '))
  return error instanceof Error ? error : new Error(String(error))
}
