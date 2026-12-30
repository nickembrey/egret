/** The sum of points, which may be tenths, without the stray digits that adding fractions leaves.
 * No question is given more than six decimal places. */
export const sumPoints = (points: number[]): number =>
  Math.round(points.reduce((sum, one) => sum + one, 0) * 1e6) / 1e6
