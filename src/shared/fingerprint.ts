/** What stands for a thing as a screen read it: it is another once the thing has changed. */
import { createHash } from 'node:crypto'

export const fingerprintOf = (text: string): string =>
  createHash('sha256').update(text).digest('hex')
