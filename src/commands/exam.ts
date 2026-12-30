import type { PrintingPart } from '../printing/record'

/** The parts of an exam as the command line names them: `<quiz>:<number>,<number>`, a quiz with the
 * numbers `headings` lists for it. */
export function examPartsFrom(named: string[]): PrintingPart[] {
  return named.map(part => {
    const [quiz, numbers, ...more] = part.split(':')
    if (!quiz || !numbers || more.length || !/^\d+(,\d+)*$/.test(numbers)) {
      throw new Error(`${part}: name a quiz and its chosen headings as <quiz>:<number>,<number>`)
    }
    return { quiz, chosen: numbers.split(',').map(Number) }
  })
}
