/** How the page's server is asked and answers, beneath what is asked. */
import type { IncomingMessage } from 'node:http'
import { isNotThere, messageOf, Refusal } from '../shared/errors'

/** What is asked of the page's server: by what method, and what is sent with it, up to a number of
 * bytes. */
export interface PageRequest {
  method: string
  body(limit: number): Promise<Buffer>
}

/** The most bytes that an uploaded file may have. */
export const LARGEST_UPLOAD = 400_000_000

export interface PageAnswer {
  status?: number
  type?: string
  body: string | Buffer
  /** Done once the page has the answer. */
  afterwards?: () => void
}

export const answerJson = (value: unknown): PageAnswer => ({
  type: 'application/json',
  body: JSON.stringify(value),
})

/** Why more bytes were sent than the page's server takes, or null when they were not. */
export const tooLarge = (size: number, limit: number): Refusal | null =>
  size > limit ? new Refusal('the upload is too large', 413) : null

/** What a request sends, up to `limit` bytes. One that sends more is read to its end without being
 * kept, so that its sender hears the refusal instead of losing the connection. */
export function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) chunks.length = 0
      else chunks.push(chunk)
    })
    request.on('end', () => {
      const refused = tooLarge(size, limit)
      if (refused) reject(refused)
      else resolve(Buffer.concat(chunks))
    })
    request.on('error', reject)
    // An upload cut off before its end has no answer to wait for.
    request.on('close', () => reject(new Refusal('the upload was cut off')))
  })
}

/** The answer `work` gives; a refusal or a failure is an answer too, which says why. */
export async function answerOrRefusal(
  work: () => PageAnswer | Promise<PageAnswer>,
): Promise<PageAnswer & { status: number; type: string }> {
  try {
    return { status: 200, type: 'text/plain; charset=utf-8', ...(await work()) }
  } catch (error) {
    return {
      ...answerJson({ error: messageOf(error) }),
      status: statusOf(error),
      type: 'application/json',
    }
  }
}

function statusOf(error: unknown): number {
  if (error instanceof Refusal) return error.status
  return isNotThere(error) ? 404 : 400
}
