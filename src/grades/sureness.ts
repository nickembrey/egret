/** How sure a reading must be for its answer to be graded without the instructor. */

/** A reading is graded without the instructor when every network gives each digit read at least
 * this chance, unless it is a wrong answer that may be the right one misread (SEEN). The value was
 * chosen on calibration digits alone: 80,694 of NIST's and those of writers of the other sets who
 * trained nothing. */
export const SURE = 0.99

/** A reading that is the paper's right answer is graded right without the instructor when every
 * network gives each of its digits at least this chance, which is less than SURE asks. For such a
 * reading to be a mistake, a wrong answer must have been misread as exactly the right one, which is
 * far rarer than a misreading of any kind, and the mistake takes nothing from any student. It is
 * the lowest level at which, on the calibration writers, fewer than one wrong answer in 7,500 was
 * graded right this way when wrong answers differ from the right one by any digit. On writers kept
 * out of calibration more were. */
export const MATCH = 0.9

/** A number read as something other than the right answer is graded wrong without the instructor
 * only when no network gives the right answer's digit even this chance, at every place where the
 * two differ. It is the mildest level at which the calibration sets left no digit that could be
 * read either way among right answers graded wrong unseen. */
export const SEEN = 1e-4
