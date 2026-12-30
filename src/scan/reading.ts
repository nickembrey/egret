/** What was read in an answer box. `confidence` is that of the least certain
 * digit, 0 to 1; how much is enough to grade it is said in
 * `src/grades/sureness.ts`. */
export interface Reading {
  state: 'read' | 'blank' | 'unclear'
  text: string
  confidence: number
  /** For a number that was read: one row for each digit of `text`, in order,
   * giving for the digits 0 to 9 the greatest chance any network gave it. */
  seen?: number[][]
}

/** The most confidence a reading has that waits for the instructor. */
export const UNSURE = 0.5
