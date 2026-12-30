/** Words that the program and the page both use. */

/** The word that goes with a count: `one` for 1, and `many` for every other number. */
export const plural = (count: number, one: string, many: string): string =>
  count === 1 ? one : many
