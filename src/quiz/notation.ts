/** How a quiz writes values and numbers. The page's designer and the program both read it here. */

/** The name of a value, and where in a text one is shown, as in `[[limit]]`. */
const NAME = '[A-Za-z][A-Za-z0-9_]{0,47}'
export const VALUE_NAME = new RegExp(`^${NAME}$`)
export const PLACEHOLDER = new RegExp(`\\[\\[(${NAME})\\]\\]`, 'g')

/** A number in plain digits. */
export const PLAIN_NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/

/** A number is written one character to a cell, in a row of this many cells whatever the answer. */
export const CELLS = 6

/** The names in a formula, of values and of functions. What stands in quotation marks is words. */
export const namesInFormula = (formula: string): string[] =>
  formula.replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/[A-Za-z][A-Za-z0-9_]*/g) ?? []
