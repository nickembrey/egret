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
