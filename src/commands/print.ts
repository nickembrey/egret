/** The `print` command: makes papers of a quiz. */
import { resolve } from 'node:path'
import { countPdfPages } from '../paper/page-breaks'
import { createPrinting } from '../printing/create'
import type { Printing } from '../printing/record'
import { loadQuiz } from '../quiz/files'
import { PRINTING_FILES, printingPath, quizPath } from '../storage/paths'
import type { Command } from './command'

export const printCommand: Command = {
  name: 'print',
  usage: 'print <quiz> --copies N',
  help: `\
  node dist/egret.mjs print <quiz> --copies N     make N papers, each with its own code and values
        [--duplex]                                start each paper on a fresh sheet when printing two-sided`,

  // A quiz's papers are headed with the quiz's own title; only an exam is given one.
  accepts: ({ words, options }) =>
    words.length === 1 && !!options.copies && options.title === undefined,

  async run({ data, words: [slug], options }) {
    const quiz = await loadQuiz(resolve(data, ...quizPath(slug!)), slug!)
    const printing = await createPrinting(data, {
      title: quiz.title,
      parts: [{ quiz: quiz.slug }],
      copies: Number(options.copies),
      duplex: options.duplex,
    })
    sayWhatWasPrinted(data, printing)
  },
}

/** Says what was made and where it is. The count is of the PDF's own pages, blank backs included,
 * so that it can be checked against what the printer is sent. */
export function sayWhatWasPrinted(data: string, printing: Printing): void {
  const pages = printing.papers.reduce(
    (sum, paper) => sum + countPdfPages(paper.layout, printing.duplex),
    0,
  )
  console.log(
    `Printing ${printing.code}: ${printing.papers.length} papers, ${pages} pages in the PDF`,
  )
  console.log(resolve(data, ...printingPath(printing.code, PRINTING_FILES.papers)))
}
