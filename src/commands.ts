import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { examParts, type Choice } from './blocks'
import { namesReport, readNames, type NameReader } from './names'
import { gradingOf, loadPrinting, regradePrinting, type PrintingPart } from './printing'
import { drawValues, materialize, type GradingChange, type QuizSource } from './quiz'
import { readScan } from './results'
import { isNotThere, messageOf } from './shared/errors'
import { plural } from './shared/wording'
import { PRINTING_FILES } from './storage/paths'
import { scansIn } from './zip'

/** What a command says: `out` on standard output, `problems` on standard error; any problem fails
 * the command. */
export interface Said {
  out: string[]
  problems: string[]
}

/** The `read` command: reads each scanned file, and each in a zip file, and says which paper each
 * page is, then, unless `names` is false, reads the names written on the papers of the printings
 * just scanned that have none yet. A name read is a suggestion; only the instructor sets a paper's
 * name. `load` stands in for the name reader in the tests. */
export async function readFiles(
  data: string,
  files: readonly string[],
  options: { names: boolean; load?: () => Promise<NameReader> },
): Promise<Said> {
  const out: string[] = []
  const problems: string[] = []
  const printings = new Set<string>()
  let unread = 0
  let blank = 0
  const read = async (bytes: Uint8Array, name: string) => {
    for (const page of await readScan(data, bytes, basename(name))) {
      if (page.error) unread++
      else if (page.blank) blank++
      if (page.printing) printings.add(page.printing)
      out.push(`${name} page ${page.page}: ${page.paper ?? `NOT READ: ${page.error}`}`)
    }
  }
  for (const file of files) {
    // A file that cannot be opened from the disk is said and counted, and the files after it are
    // still read.
    const bytes = await readFile(resolve(file)).catch((error: Error) => error)
    if (bytes instanceof Error) {
      unread++
      out.push(`${basename(file)}: NOT READ: ${bytes.message}`)
      continue
    }
    if (!/\.zip$/i.test(file)) {
      await read(bytes, basename(file))
      continue
    }
    try {
      const { scans, others } = scansIn(bytes)
      for (const scan of scans) await read(scan.bytes, scan.name)
      out.push(
        `${basename(file)}: ${scans.length} scanned ${plural(scans.length, 'file', 'files')}${others ? `, and ${others} of another kind passed over` : ''}`,
      )
    } catch (error) {
      unread++
      out.push(`${basename(file)}: NOT READ: ${messageOf(error)}`)
    }
  }
  // The scans are recorded by now. Whatever goes wrong reading names is said beside them and fails
  // the command; it does not undo them or hide the lines below.
  if (options.names && printings.size) {
    try {
      const outcome = await readNames(data, [...printings], options.load)
      out.push(...namesReport(outcome))
      // Names asked for and not read fail the command, as a page not read does: the reader not
      // loading, a box not read, or a paper whose page with the name box has not been scanned.
      const unread =
        outcome.problems.length +
        outcome.unscanned.length +
        (outcome.unavailable ? outcome.waiting : 0)
      if (unread) {
        problems.push(
          `${unread} ${plural(unread, 'name was', 'names were')} not read; --no-names reads scans without them`,
        )
      }
    } catch (error) {
      problems.push(`the names were not read: ${messageOf(error)}`)
    }
  }
  // A page passed over as blank is counted, so that it can be checked against the sheets scanned.
  if (blank) out.push(`${blank} blank ${plural(blank, 'page', 'pages')} passed over`)
  // A page that was not read is said on the page's line and by the command's result.
  if (unread) {
    problems.push(`${unread} ${plural(unread, 'page or file was', 'pages or files were')} not read`)
  }
  return { out, problems }
}

/** What an exam can choose of a quiz, one line each with its number, a title of more lines run into
 * one, a heading that stands under another set in below it. A value that each paper draws for
 * itself stays as the quiz writes it. Questions no exam can take are said. */
export function headingLines(source: QuizSource): string[] {
  const { opening, choices, loose } = examParts(
    materialize(
      source,
      drawValues(source, () => 0),
    ),
    {},
  )
  const level = (choice: Choice): number =>
    choice.within === null ? 0 : 1 + level(choices[choice.within]!)
  return [
    ...choices.map(
      (choice, index) =>
        `${index + 1}\t${'  '.repeat(level(choice))}${choice.title.replace(/\s+/g, ' ').trim()}\t${choice.questions} ${plural(choice.questions, 'question', 'questions')}`,
    ),
    ...(opening.length
      ? ["An exam that takes any of these also carries the quiz's opening text."]
      : []),
    ...(loose
      ? [
          `${loose} ${plural(loose, 'question stands', 'questions stand')} before the quiz's first heading, under none: no exam takes ${plural(loose, 'it', 'them')}.`,
        ]
      : []),
  ]
}

/** The parts of an exam as the command line names them: `<quiz>:<number>,<number>`, a quiz with the
 * numbers `headings` lists for it. */
export function examRequest(named: string[]): PrintingPart[] {
  return named.map(part => {
    const [quiz, numbers, ...more] = part.split(':')
    if (!quiz || !numbers || more.length || !/^\d+(,\d+)*$/.test(numbers)) {
      throw new Error(`${part}: name a quiz and its chosen headings as <quiz>:<number>,<number>`)
    }
    return { quiz, chosen: numbers.split(',').map(Number) }
  })
}

/** A change of grading as the command line names it, a piece each: `answer:<question>=<value>`,
 * `from:<question>=<value's name>`, `tolerance:<question>=<number>`, `points:<question>=<number>`
 * and `formula:<value>=<formula>`. An answer is a number, the place of the right choice counted
 * from 0 as a lesson writes it, or true or false; `from` names the value of the quiz that is the
 * question's answer on each paper. */
export function gradingRequest(named: string[]): GradingChange {
  // Kept by name as given, whatever the name: a question called __proto__ is only a name here.
  const questions = new Map<string, Record<string, number | boolean | string>>()
  const formulas = new Map<string, string>()
  for (const piece of named) {
    const found = /^(answer|from|tolerance|points|formula):([^=]+)=(.*)$/s.exec(piece)
    if (!found) {
      throw new Error(
        `${piece}: say a change as answer:<question>=<value>, from:<question>=<value's name>, tolerance:<question>=<number>, points:<question>=<number> or formula:<value>=<formula>`,
      )
    }
    const [, what, name, value] = found as unknown as [
      string,
      'answer' | 'from' | 'tolerance' | 'points' | 'formula',
      string,
      string,
    ]
    if (what === 'formula' ? formulas.has(name) : questions.get(name)?.[what] !== undefined) {
      throw new Error(`${piece}: the ${what} of ${name} is given twice`)
    }
    if (what === 'formula') {
      formulas.set(name, value)
      continue
    }
    if (what === 'from') {
      questions.set(name, { ...questions.get(name), from: value })
      continue
    }
    // A number is written in plain digits, as a lesson writes one.
    const said =
      what === 'answer' && (value === 'true' || value === 'false')
        ? value === 'true'
        : /^-?\d+(\.\d+)?$/.test(value)
          ? Number(value)
          : null
    if (said === null) {
      throw new Error(
        `${piece}: ${what === 'answer' ? 'an answer is a number in plain digits, or true or false' : `${what === 'points' ? 'points are' : 'a tolerance is'} a number in plain digits`}`,
      )
    }
    questions.set(name, { ...questions.get(name), [what]: said })
  }
  return { questions: Object.fromEntries(questions), formulas: Object.fromEntries(formulas) }
}

/** The `regrade` command. With no change named it says how the quiz of the printing is graded now,
 * a line for each question and each calculated value; with changes, it makes them and says whether
 * anything changed. */
export async function regradeSaid(
  data: string,
  code: string,
  slug: string,
  named: string[],
): Promise<string[]> {
  const missing = (error: NodeJS.ErrnoException) => {
    throw isNotThere(error) && error.path?.endsWith(PRINTING_FILES.record)
      ? new Error(`there is no printing ${code} in ${data}`)
      : error
  }
  if (named.length) {
    return [
      (await regradePrinting(data, code, slug, gradingRequest(named)).catch(missing))
        ? `Printing ${code}: the grading of ${slug} is changed, and every paper is graded by it from now on. What it replaces stays in the printing's history.`
        : `Printing ${code}: ${slug} is graded that way already; nothing was changed.`,
    ]
  }
  const { printing, sources } = await loadPrinting(data, code).catch(missing)
  const index = printing.parts.findIndex(part => part.quiz === slug)
  if (index < 0) throw new Error(`printing ${code} is not made of the quiz ${slug}`)
  const { questions, formulas } = gradingOf(sources[index]!)
  // A choice's answer is its place counted from 0, as a lesson writes it and as a change gives it,
  // with the choice's words beside it.
  return [
    ...questions.map(question =>
      [
        `question ${question.id}`,
        question.kind,
        question.from
          ? `answer: the value ${question.from}`
          : `answer: ${question.answer}${question.kind === 'multiple-choice' ? ` (${question.options[question.answer as number]}; places count from 0)` : ''}`,
        ...(question.tolerance === null ? [] : [`tolerance: ${question.tolerance}`]),
        `points: ${question.points}`,
      ].join('\t'),
    ),
    ...formulas.map(value => `value ${value.name}\tformula: ${value.formula}`),
  ]
}
