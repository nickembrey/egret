import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pdfPages } from './pdf'
import { examRequest, headingLines, readFiles, regradeSaid } from './commands'
import { modelFolder, NAME_MODEL } from './names'
import { createPrinting, existingPrintings, listQuizSlugs, loadQuiz, printingFolder, type Printing } from './printing'
import { gradePrinting, gradesCsv } from './results'
import { serve } from './server'

const HELP = `Egret: paper quizzes on your own computer

Run from the egret folder after npm install and npm run build:

  node dist/egret.mjs serve [--port N]            open Egret as a page on this computer (port 4725 unless given);
                                                  anyone using this computer can open it while it runs, no one elsewhere
  node dist/egret.mjs quizzes                     list the quizzes in the data folder
  node dist/egret.mjs print <quiz> --copies N     make N papers, each with its own code and values
        [--duplex]                                start each paper on a fresh sheet when printing two-sided
  node dist/egret.mjs headings <quiz>             list what an exam can choose of a quiz, each with its number
  node dist/egret.mjs exam <quiz>:<numbers>... --title "..." --copies N [--duplex]
                                                  make N papers of an exam: the chosen headings of each quiz named,
                                                  as in  exam loops:1,3 arrays:2 --title "Midterm" --copies 30
  node dist/egret.mjs read <scan.pdf|png|jpg|zip>...
                                                  read scanned papers, say which paper each page is, and read the names written on them
        [--no-names]                              leave the names unread
  node dist/egret.mjs grades <printing>           print a printing's grades as CSV
  node dist/egret.mjs regrade <printing> <quiz>   say how a quiz of a printing is graded now: each question and calculated value
  node dist/egret.mjs regrade <printing> <quiz> <change>...
                                                  change it, and grade every paper of the printing by it: each change is one of
                                                    answer:<question>=<value>   a number, the place of the right choice from 0, or true or false
                                                    from:<question>=<value>     the value of the quiz that is its answer on each paper
                                                    tolerance:<question>=<number>     points:<question>=<number>
                                                    formula:<value>="<formula>"       the formula of a calculated value
                                                  as in  regrade K7AF loops points:q2=3 formula:count="ceil(limit / step)"

  --data <folder>   where quizzes and printings are kept (default: egret-data in your home folder)

Names are read by a model that runs on this computer, as suggestions for you to confirm. It needs the optional
package onnxruntime-web, and fetches its model (${NAME_MODEL.megabytes} MB, from huggingface.co) once into
${modelFolder()}
(set EGRET_MODELS to keep it elsewhere). Without either, no names are read.
`

async function main() {
  const made = (printing: Printing) => {
    // The count is of the PDF's own pages, blank backs included, so it can be checked against what the printer is sent.
    console.log(`Printing ${printing.code}: ${printing.papers.length} papers, ${printing.papers.reduce((sum, paper) => sum + pdfPages(paper.layout, printing.duplex), 0)} pages in the PDF`)
    console.log(resolve(printingFolder(data, printing.code), 'papers.pdf'))
  }

  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    data: { type: 'string', default: join(homedir(), 'egret-data') }, copies: { type: 'string' },
    title: { type: 'string' }, port: { type: 'string', default: '4725' },
    duplex: { type: 'boolean', default: false }, 'no-names': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
  } })
  const data = resolve(values.data!), [command, ...rest] = positionals
  if (values.help || !command) { process.stdout.write(HELP); return }
  if (command === 'serve') {
    if (rest.length || !/^\d{1,5}$/.test(values.port!) || Number(values.port) > 65535) throw new Error('usage: node dist/egret.mjs serve [--port N]')
    const { link } = await serve(data, Number(values.port))
    console.log(`Egret is open at ${link}\nAnyone using this computer can open that page while Egret runs; no other computer can.\nData folder: ${data}\nPress Ctrl+C to stop.`)
  } else if (command === 'quizzes') {
    // A quiz that cannot be read is listed with the reason; the others still are.
    for (const slug of await listQuizSlugs(data)) {
      const quiz = await loadQuiz(resolve(data, 'quizzes', slug), slug).catch((error: unknown) => error instanceof Error ? error : new Error(String(error)))
      console.log(quiz instanceof Error ? `${slug}\tNOT READ: ${quiz.message}` : `${slug}\t${quiz.title}${quiz.values ? '\t(randomized)' : ''}`)
    }
    console.log(`printings: ${(await existingPrintings(data)).join(' ') || 'none'}`)
  } else if (command === 'print') {
    // A quiz's papers are headed with the quiz's own title; only an exam is given one.
    if (rest.length !== 1 || !values.copies || values.title !== undefined) throw new Error('usage: node dist/egret.mjs print <quiz> --copies N')
    const quiz = await loadQuiz(resolve(data, 'quizzes', rest[0]!), rest[0]!)
    made(await createPrinting(data, { title: quiz.title, parts: [{ quiz: quiz.slug }], copies: Number(values.copies), duplex: values.duplex! }))
  } else if (command === 'headings') {
    if (rest.length !== 1) throw new Error('usage: node dist/egret.mjs headings <quiz>')
    for (const line of headingLines(await loadQuiz(resolve(data, 'quizzes', rest[0]!), rest[0]!))) console.log(line)
  } else if (command === 'exam') {
    if (!rest.length || !values.copies || values.title === undefined) throw new Error('usage: node dist/egret.mjs exam <quiz>:<numbers>... --title "..." --copies N')
    made(await createPrinting(data, { title: values.title, parts: examRequest(rest), copies: Number(values.copies), duplex: values.duplex! }))
  } else if (command === 'read') {
    if (!rest.length) throw new Error('usage: node dist/egret.mjs read <scan file>...')
    const said = await readFiles(data, rest, { names: !values['no-names'] })
    for (const line of said.out) console.log(line)
    for (const problem of said.problems) console.error(`egret: ${problem}`)
    if (said.problems.length) process.exitCode = 1
  } else if (command === 'grades') {
    if (rest.length !== 1) throw new Error('usage: node dist/egret.mjs grades <printing>')
    const graded = await gradePrinting(data, rest[0]!).catch((error: NodeJS.ErrnoException) => {
      throw error.code === 'ENOENT' ? new Error(`there is no printing ${rest[0]} in ${data}`) : error
    })
    process.stdout.write(gradesCsv(graded.papers))
    // The file has a row for each scanned paper only; how many have none is said beside it.
    const unscanned = graded.papers.filter(paper => !paper.scanned).length
    if (unscanned) console.error(`egret: ${unscanned} of ${graded.papers.length} papers ${unscanned === 1 ? 'has' : 'have'} not been scanned and ${unscanned === 1 ? 'has' : 'have'} no row`)
  } else if (command === 'regrade') {
    if (rest.length < 2) throw new Error('usage: node dist/egret.mjs regrade <printing> <quiz> [<change>...]')
    for (const line of await regradeSaid(data, rest[0]!, rest[1]!, rest.slice(2))) console.log(line)
  } else throw new Error(`unknown command: ${command}\n\n${HELP}`)
}

main().catch(error => { console.error(`egret: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1 })
