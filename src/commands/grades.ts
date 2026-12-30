/** The `grades` command: prints the grades of a printing. */
import { gradePrinting } from '../grades/grade-paper'
import { gradesFile } from '../grades/grades-file'
import { isNotThere } from '../shared/errors'
import { plural } from '../shared/wording'
import type { Command } from './command'

export const gradesCommand: Command = {
  name: 'grades',
  usage: 'grades <printing>',
  help: "  node dist/egret.mjs grades <printing>           print a printing's grades as CSV",
  accepts: ({ words }) => words.length === 1,
  async run({ data, words: [code] }) {
    const { papers } = await gradePrinting(data, code!).catch((error: unknown) => {
      throw isNotThere(error) ? new Error(`there is no printing ${code} in ${data}`) : error
    })
    process.stdout.write(gradesFile(papers))
    // The file has a row for each scanned paper only; how many have none is said beside it.
    const unscanned = papers.filter(paper => !paper.scanned).length
    if (!unscanned) return
    const have = plural(unscanned, 'has', 'have')
    console.error(
      `egret: ${unscanned} of ${papers.length} papers ${have} not been scanned and ${have} no row`,
    )
  },
}
