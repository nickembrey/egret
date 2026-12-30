/** The `exam` command: prints an exam made of parts of several quizzes. */
import { createPrinting } from '../printing/create'
import type { PrintingPart } from '../printing/record'
import type { Command } from './command'
import { sayWhatWasPrinted } from './print'

export const examCommand: Command = {
  name: 'exam',
  usage: 'exam <quiz>:<numbers>... --title "..." --copies N',
  help: `\
  node dist/egret.mjs exam <quiz>:<numbers>... --title "..." --copies N [--duplex]
                                                  make N papers of an exam: the chosen headings of each quiz named,
                                                  as in  exam loops:1,3 arrays:2 --title "Midterm" --copies 30`,

  accepts: ({ words, options }) =>
    words.length > 0 && !!options.copies && options.title !== undefined,

  async run({ data, words, options }) {
    const printing = await createPrinting(data, {
      title: options.title!,
      parts: examPartsFrom(words),
      copies: Number(options.copies),
      duplex: options.duplex,
    })
    sayWhatWasPrinted(data, printing)
  },
}

/** The parts of an exam as they are typed: `<quiz>:<number>,<number>`, a quiz with the numbers that
 * `headings` lists for it. */
export function examPartsFrom(words: string[]): PrintingPart[] {
  return words.map(word => {
    const [quiz, numbers, ...more] = word.split(':')
    if (!quiz || !numbers || more.length || !/^\d+(,\d+)*$/.test(numbers)) {
      throw new Error(`${word}: name a quiz and its chosen headings as <quiz>:<number>,<number>`)
    }
    return { quiz, chosen: numbers.split(',').map(Number) }
  })
}
