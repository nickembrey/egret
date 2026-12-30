/** Names that code written for Node expects to find. */
import { Buffer } from 'buffer'
export { Buffer }
/** node:url's, which is the browser's own. */
export const URL = globalThis.URL
export const process = {
  env: {} as Record<string, string | undefined>,
  platform: 'browser',
  cwd: () => '/',
  nextTick: (work: (...given: unknown[]) => void, ...given: unknown[]) =>
    queueMicrotask(() => work(...given)),
}
export const setImmediate = (work: (...given: unknown[]) => void, ...given: unknown[]) =>
  setTimeout(work, 0, ...given)
