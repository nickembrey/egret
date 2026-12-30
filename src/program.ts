import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { plural } from './shared/wording'
import { PRINTING_FILES, printingPath, quizPath } from './storage/paths'
import { examPartsFrom } from './commands/exam'
import { headingLines } from './commands/headings'
import { readFiles } from './commands/read'
import { regrade } from './commands/regrade'
import { gradePrinting } from './grades/grade-paper'
import { gradesFile } from './grades/grades-file'
import { pdfPages } from './paper/page-breaks'
import { createPrinting } from './printing/create'
import { existingPrintings, type Printing } from './printing/record'
import { listQuizSlugs, loadQuiz } from './quiz/files'
import { isNotThere, messageOf } from './shared/errors'
import { refuseNewerFolder } from './storage/data-folder'
import type { ToStarter } from './update/starter'
import { describeVersion, updater } from './update/updater'
import { saveChosenVersion, readChosenVersion, FIRST } from './update/versions'
import { serve } from './web/server'

const HELP = `Egret: paper quizzes on your own computer

It needs Node.js 22.13 or later from nodejs.org, which brings npm, and no developer tools or git.
Run from the egret folder after npm ci and npm run build:

  node dist/egret.mjs serve [--port N]            open Egret as a page on this computer (port 4725 unless given),
                                                  to keep a course, write quizzes, make papers and check grades;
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

  node dist/egret.mjs update                      say which version of Egret runs, and the branches of the copy of its code on
                                                  GitHub that it can be updated from
  node dist/egret.mjs update <branch>             fetch that branch, build it beside this version and use it from now on
  node dist/egret.mjs update --copy <owner/name>  use another copy on GitHub. Its code runs on this computer beside your students'
                                                  names and grades: name only one whose owner you trust with them
  node dist/egret.mjs back                        go back to the version used before

  --data <folder>   where quizzes and printings are kept (default: egret-data in your home folder)

Names are read by a model that comes with Egret and runs on this computer, as suggestions for you to confirm.
`

/** Tells the starter, which runs this program under it. */
const tellStarter = (told: ToStarter) =>
  new Promise<void>(done => {
    if (process.send) process.send(told, () => done())
    else done()
  })

async function main() {
  const made = (printing: Printing) => {
    // The count is of the PDF's own pages, blank backs included, so it can be checked against what
    // the printer is sent.
    console.log(
      `Printing ${printing.code}: ${printing.papers.length} papers, ${printing.papers.reduce((sum, paper) => sum + pdfPages(paper.layout, printing.duplex), 0)} pages in the PDF`,
    )
    console.log(resolve(data, ...printingPath(printing.code, PRINTING_FILES.papers)))
  }

  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      data: { type: 'string', default: join(homedir(), 'egret-data') },
      copies: { type: 'string' },
      title: { type: 'string' },
      copy: { type: 'string' },
      port: { type: 'string', default: '4725' },
      duplex: { type: 'boolean', default: false },
      'no-names': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  const data = resolve(values.data!)
  const [command, ...rest] = positionals
  if (values.help || !command) {
    process.stdout.write(HELP)
    return
  }
  const first = process.env.EGRET_FIRST
  const running = process.env.EGRET_VERSION ?? FIRST
  const updates = first
    ? updater(data, { first, running, trouble: process.env.EGRET_TROUBLE ?? '' })
    : null
  if (command === 'update') {
    if (!updates) throw new Error('start Egret with node dist/egret.mjs to update it')
    if (rest.length > 1 || (rest.length && values.copy !== undefined)) {
      throw new Error('usage: node dist/egret.mjs update [<branch>] or update --copy <owner/name>')
    }
    if (values.copy !== undefined) {
      console.log(
        `Egret is updated from github.com/${await updates.useCopy(values.copy)} from now on.`,
      )
      return
    }
    const state = await updates.state()
    if (!rest.length) {
      console.log(`Running: ${describeVersion(state.running)}`)
      if (!state.copy) {
        console.log(
          'No copy on GitHub is chosen to update from. Name one with update --copy <owner/name>.',
        )
        return
      }
      console.log(`Updates come from: github.com/${state.copy}`)
      for (const branch of await updates.branches()) {
        console.log(
          `${branch.name}\t${branch.commit.slice(0, 7)}${branch.commit === state.running.commit ? '\t(running)' : ''}`,
        )
      }
      return
    }
    const newest = await updates.newest(rest[0]!)
    const wanted = { id: newest.commit, copy: state.copy, branch: rest[0]!, ...newest }
    if (newest.commit === running) {
      console.log(`This version runs already: ${describeVersion(state.running)}`)
      return
    }
    console.log(`Fetching and building ${describeVersion(wanted)}`)
    await updates.prepare(state.copy!, rest[0]!, newest.commit)
    await saveChosenVersion(first!, {
      current: newest.commit,
      previous: (await readChosenVersion(first!)).current,
    })
    console.log(
      'Egret uses this version from now on. If it is open, stop it and start it again. To go back: node dist/egret.mjs back',
    )
    return
  }
  await refuseNewerFolder(data)
  // What an update asks of a version before using it: that it starts, on an empty folder, and can
  // read this data folder. It changes nothing there.
  if (command === 'check') {
    const empty = await mkdtemp(join(tmpdir(), 'egret-check-'))
    try {
      const { server, link } = await serve(empty, 0)
      try {
        const run = ((await (await fetch(`${link}api/run`)).json()) as { run: string }).run
        for (const path of ['', 'api/course', 'api/printings']) {
          if (!(await fetch(`${link}${path}`, { headers: { 'x-egret': run } })).ok) {
            throw new Error('its page does not open')
          }
        }
      } finally {
        server.close()
        server.closeAllConnections()
      }
    } finally {
      await rm(empty, { recursive: true, force: true })
    }
    return
  }
  if (command === 'serve') {
    if (rest.length || !/^\d{1,5}$/.test(values.port!) || Number(values.port) > 65535) {
      throw new Error('usage: node dist/egret.mjs serve [--port N]')
    }
    const { link } = await serve(
      data,
      Number(values.port),
      undefined,
      updates && process.send
        ? {
            updater: updates,
            leave: id => {
              void tellStarter({ switch: id }).then(() => process.exit())
            },
          }
        : undefined,
    )
    // Without its starter this program could neither be stopped from there nor replaced.
    if (process.send) process.once('disconnect', () => process.exit())
    await tellStarter({ open: Number(new URL(link).port || 80) })
    console.log(
      `Egret is open at ${link}\nAnyone using this computer can open that page while Egret runs; no other computer can.\nData folder: ${data}\nPress Ctrl+C to stop.`,
    )
  } else if (command === 'quizzes') {
    // A quiz that cannot be read is listed with the reason; the others still are.
    for (const slug of await listQuizSlugs(data)) {
      console.log(
        await loadQuiz(resolve(data, ...quizPath(slug)), slug).then(
          quiz => `${slug}\t${quiz.title}${quiz.values ? '\t(randomized)' : ''}`,
          error => `${slug}\tNOT READ: ${messageOf(error)}`,
        ),
      )
    }
    console.log(`printings: ${(await existingPrintings(data)).join(' ') || 'none'}`)
  } else if (command === 'print') {
    // A quiz's papers are headed with the quiz's own title; only an exam is given one.
    if (rest.length !== 1 || !values.copies || values.title !== undefined) {
      throw new Error('usage: node dist/egret.mjs print <quiz> --copies N')
    }
    const quiz = await loadQuiz(resolve(data, ...quizPath(rest[0]!)), rest[0]!)
    made(
      await createPrinting(data, {
        title: quiz.title,
        parts: [{ quiz: quiz.slug }],
        copies: Number(values.copies),
        duplex: values.duplex!,
      }),
    )
  } else if (command === 'headings') {
    if (rest.length !== 1) throw new Error('usage: node dist/egret.mjs headings <quiz>')
    for (const line of headingLines(
      await loadQuiz(resolve(data, ...quizPath(rest[0]!)), rest[0]!),
    )) {
      console.log(line)
    }
  } else if (command === 'exam') {
    if (!rest.length || !values.copies || values.title === undefined) {
      throw new Error(
        'usage: node dist/egret.mjs exam <quiz>:<numbers>... --title "..." --copies N',
      )
    }
    made(
      await createPrinting(data, {
        title: values.title,
        parts: examPartsFrom(rest),
        copies: Number(values.copies),
        duplex: values.duplex!,
      }),
    )
  } else if (command === 'read') {
    if (!rest.length) throw new Error('usage: node dist/egret.mjs read <scan file>...')
    const said = await readFiles(data, rest, { names: !values['no-names'] })
    for (const line of said.out) console.log(line)
    for (const problem of said.problems) console.error(`egret: ${problem}`)
    if (said.problems.length) process.exitCode = 1
  } else if (command === 'grades') {
    if (rest.length !== 1) throw new Error('usage: node dist/egret.mjs grades <printing>')
    const graded = await gradePrinting(data, rest[0]!).catch((error: unknown) => {
      throw isNotThere(error) ? new Error(`there is no printing ${rest[0]} in ${data}`) : error
    })
    process.stdout.write(gradesFile(graded.papers))
    // The file has a row for each scanned paper only; how many have none is said beside it.
    const unscanned = graded.papers.filter(paper => !paper.scanned).length
    if (unscanned) {
      console.error(
        `egret: ${unscanned} of ${graded.papers.length} papers ${plural(unscanned, 'has', 'have')} not been scanned and ${plural(unscanned, 'has', 'have')} no row`,
      )
    }
  } else if (command === 'regrade') {
    if (rest.length < 2) {
      throw new Error('usage: node dist/egret.mjs regrade <printing> <quiz> [<change>...]')
    }
    for (const line of await regrade(data, rest[0]!, rest[1]!, rest.slice(2))) console.log(line)
  } else {
    throw new Error(`unknown command: ${command}\n\n${HELP}`)
  }
}

main().catch(async (error: unknown) => {
  const failed = messageOf(error)
  console.error(`egret: ${failed}`)
  process.exitCode = 1
  await tellStarter({ failed })
})
