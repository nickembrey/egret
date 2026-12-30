/** How the page says counts, sizes and dates. */
import { plural } from '../../src/shared/wording'

/** A count with its word: 1 paper, 2 papers. */
export const counted = (count: number, one: string, many: string): string =>
  `${count} ${plural(count, one, many)}`

export const shortDay = (at: string): string =>
  new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' })

export function sizeInWords(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`
  if (bytes < 1e6) return `${Math.round(bytes / 1000)} KB`
  return `${Math.round(bytes / 1e5) / 10} MB`
}

/** One text put before another in a list, with the numbers in them by their size. */
export const inOrder = (one: string, other: string): number =>
  one.localeCompare(other, undefined, { numeric: true })
