/** Changes how papers already printed are graded. */
import { requireAnswerFits } from '../paper/answer-fits'
import { currentGrading, type GradedQuestion, type Grading } from '../quiz/current-grading'
import { applyGradingChange } from '../quiz/grading-change'
import type { GradingChange, QuestionRule, QuizSource } from '../quiz/quiz'
import { readableError } from '../shared/errors'
import { inTurn } from '../shared/queue'
import { composePaper } from './compose'
import { addHistory } from './history'
import { loadPrinting, paperLabel, type Printing } from './record'

/** Changes how a printing's papers are graded: `change` gives, for the quiz `slug` of it, answers,
 * tolerances and points of questions and formulas of calculated values, and every paper is graded
 * by them the next time it is graded. A change can say nothing else, so which questions a paper
 * has, the kind of each and the values it drew are as they were printed.
 *
 * What a change gives that is already so is left out; false means nothing was left, and nothing was
 * done. The rest is tried on every paper before anything is written.
 *
 * Then one line goes into the printing's history with the change in it and what each thing it gives
 * was before, written through to the disk before this returns. That line is the change and the only
 * record of it (`loadGradingChanges`), so the history and the grading cannot differ; the quiz as
 * printed stays in `sources/`, and every rule replaced stays in the history above the line that
 * replaced it. Within one running Egret, changes of one printing's grading run one after another.
 */
export function changeGrading(
  data: string,
  code: string,
  slug: string,
  change: GradingChange,
  now = new Date(),
): Promise<boolean> {
  return inTurn(`regrade ${data}\n${code}`, async () => {
    const { printing, sources } = await loadPrinting(data, code)
    const current = sources[printing.parts.findIndex(part => part.quiz === slug)]
    if (!current) throw new Error(`printing ${code} is not made of the quiz ${slug}`)
    // What names no question or calculated value of the quiz, or is no rule, is refused before
    // anything is left out.
    applyGradingChange(current, change)
    const standing = currentGrading(current)
    const differing = onlyDifferences(standing, change)
    if (!differing.questions && !differing.formulas) return false
    tryOnPapers(printing, sources, current, differing)
    const replaced = whatItReplaces(standing, differing)
    const event = { event: 'grading-changed', quiz: slug, change: differing, replaced } as const
    await addHistory(data, code, [event], now)
    return true
  })
}

const questionIn = (standing: Grading, id: string): GradedQuestion =>
  standing.questions.find(question => question.id === id)!

const formulaIn = (standing: Grading, name: string): string =>
  standing.formulas.find(value => value.name === name)!.formula

/** What a change gives that differs from how the papers are graded now. */
function onlyDifferences(standing: Grading, change: GradingChange): GradingChange {
  const questions = Object.entries(change.questions ?? {})
    .map(([id, rule]) => [id, ruleDifferences(questionIn(standing, id), rule)] as const)
    .filter(([, rule]) => Object.keys(rule).length)
  // Praxis keeps a formula without the spaces around it.
  const formulas = Object.entries(change.formulas ?? {})
    .map(([name, formula]) => [name, formula.trim()] as const)
    .filter(([name, formula]) => formula !== formulaIn(standing, name))
  return {
    ...(questions.length ? { questions: Object.fromEntries(questions) } : {}),
    ...(formulas.length ? { formulas: Object.fromEntries(formulas) } : {}),
  }
}

function ruleDifferences(standing: GradedQuestion, rule: QuestionRule): QuestionRule {
  const given = Object.entries(rule) as Array<[keyof QuestionRule, unknown]>
  return Object.fromEntries(
    given.filter(([what, value]) => value !== undefined && value !== standing[what]),
  )
}

/** Tries a change on the quiz whole, and then on every paper with its own values: each formula must
 * work out, each rule must fit its question, each paper's answer must still be one that can be
 * written in its cells, and each paper must show what it showed. */
function tryOnPapers(
  printing: Printing,
  sources: QuizSource[],
  current: QuizSource,
  change: GradingChange,
): void {
  try {
    const changed = applyGradingChange(current, change)
    const after = sources.map(source => (source === current ? changed : source))
    currentGrading(changed)
    for (const paper of printing.papers) {
      composePaper(printing, after, paper).questions.forEach(requireAnswerFits)
    }
    requirePapersUnchanged(printing, sources, after)
  } catch (error) {
    throw readableError(error)
  }
}

/** A calculated value may be shown on a paper, in its text or a question's wording. A formula that
 * would make any paper show another number is refused, since the paper is printed. */
function requirePapersUnchanged(
  printing: Printing,
  before: QuizSource[],
  after: QuizSource[],
): void {
  const other = printing.papers.find(
    paper => whatItShows(printing, before, paper) !== whatItShows(printing, after, paper),
  )
  if (!other) return
  throw new Error(
    `paper ${paperLabel(printing.code, other.number)} would show another number than it was printed with: a calculated value that a paper shows keeps its formula`,
  )
}

/** What a paper shows, a question as its key, wording and choices. */
function whatItShows(
  printing: Printing,
  sources: QuizSource[],
  paper: Printing['papers'][number],
): string {
  const { blocks } = composePaper(printing, sources, paper).content
  return JSON.stringify(
    blocks.map(block =>
      block.kind === 'question' ? [block.key, block.prompt, block.options] : block,
    ),
  )
}

/** What each thing a change gives was until now. */
function whatItReplaces(standing: Grading, { questions, formulas }: GradingChange): GradingChange {
  const rules = Object.entries(questions ?? {}).map(
    ([id, rule]) => [id, replacedRule(questionIn(standing, id), rule)] as const,
  )
  const names = Object.keys(formulas ?? {})
  return {
    ...(questions ? { questions: Object.fromEntries(rules) } : {}),
    ...(formulas
      ? { formulas: Object.fromEntries(names.map(name => [name, formulaIn(standing, name)])) }
      : {}),
  }
}

/** An answer is kept as it was given, itself or by a value's name. */
function replacedRule(standing: GradedQuestion, rule: QuestionRule): QuestionRule {
  const answer = standing.from === null ? { answer: standing.answer! } : { from: standing.from }
  return {
    ...(rule.answer !== undefined || rule.from !== undefined ? answer : {}),
    ...(rule.tolerance !== undefined ? { tolerance: standing.tolerance! } : {}),
    ...(rule.points !== undefined ? { points: standing.points } : {}),
  }
}
