/** Changes how papers already printed are graded. */
import { requireAnswerFits } from '../paper/answer-fits'
import { currentGrading } from '../quiz/current-grading'
import { applyGradingChange } from '../quiz/grading-change'
import type { GradingChange, QuestionRule, QuizSource } from '../quiz/quiz'
import { readableError } from '../shared/errors'
import { inTurn } from '../shared/queue'
import { composePaper } from './compose'
import { addHistory } from './history'
import { loadPrinting, paperLabel, type Printing } from './record'

/** What each paper of a printing shows, a question as its key, wording and choices: for telling
 * whether a change alters it. */
const whatPapersShow = (printing: Printing, sources: QuizSource[]) =>
  printing.papers.map(paper =>
    JSON.stringify(
      composePaper(printing, sources, paper).content.blocks.map(block =>
        block.kind === 'question' ? [block.key, block.prompt, block.options] : block,
      ),
    ),
  )

/** Changes how a printing's papers are graded: `change` gives, for the quiz `slug` of it, answers,
 * tolerances and points of questions and formulas of calculated values, and every paper is graded
 * by them the next time it is graded. A change can say nothing else, so which questions a paper
 * has, the kind of each and the values it drew are as they were printed.
 *
 * What a change gives that is already so is left out; false means nothing was left, and nothing was
 * done. The rest is tried on every paper, with its own values, before anything is written: each
 * formula must work out, each rule must fit its question, each paper's answer must still be one
 * that can be written in its cells, and each paper must show what it showed. A calculated value may
 * be shown on a paper, in its text or a question's wording; a formula that would make any paper
 * show another number is refused, since the paper is printed.
 *
 * Then one line goes into the printing's history with the change in it and what each thing it gives
 * was before, written through to the disk before this returns. That line is the change and the only
 * record of it (`loadGrading`), so the history and the grading cannot differ; the quiz as printed
 * stays in `sources/`, and every rule replaced stays in the history above the line that replaced
 * it. Within one running Egret, changes of one printing's grading run one after another. */
export function changeGrading(
  data: string,
  code: string,
  slug: string,
  change: GradingChange,
  now = new Date(),
): Promise<boolean> {
  return inTurn(`regrade ${data}\n${code}`, async () => {
    const { printing, sources } = await loadPrinting(data, code)
    const index = printing.parts.findIndex(part => part.quiz === slug)
    if (index < 0) throw new Error(`printing ${code} is not made of the quiz ${slug}`)
    const current = sources[index]!
    const standing = currentGrading(current)
    // What names no question or calculated value of the quiz, or is no rule, is refused before
    // anything is left out.
    applyGradingChange(current, change)
    // Only what differs from how the printing is graded now is a change. A formula is compared as
    // Praxis keeps it, without the spaces around it.
    const formulas = Object.fromEntries(
      Object.entries(change.formulas ?? {})
        .map(([name, formula]) => [name, formula.trim()] as const)
        .filter(
          ([name, formula]) =>
            standing.formulas.find(value => value.name === name)?.formula !== formula,
        ),
    )
    const questions = Object.fromEntries(
      Object.entries(change.questions ?? {}).flatMap(([id, rule]) => {
        const so = standing.questions.find(question => question.id === id)!
        const differing = Object.fromEntries(
          Object.entries(rule).filter(
            ([what, value]) =>
              value !== undefined &&
              so[what as 'answer' | 'from' | 'tolerance' | 'points'] !== value,
          ),
        )
        return Object.keys(differing).length ? [[id, differing as QuestionRule]] : []
      }),
    )
    const differing: GradingChange = {
      ...(Object.keys(questions).length ? { questions } : {}),
      ...(Object.keys(formulas).length ? { formulas } : {}),
    }
    if (!differing.questions && !differing.formulas) return false
    try {
      const after = sources.map((source, position) =>
        position === index ? applyGradingChange(current, differing) : source,
      )
      // Tried on the quiz whole, and then on every paper with its own values.
      currentGrading(after[index]!)
      for (const paper of printing.papers) {
        for (const question of composePaper(printing, after, paper).questions.values()) {
          requireAnswerFits(question)
        }
      }
      const before = whatPapersShow(printing, sources)
      const paper = whatPapersShow(printing, after).findIndex((then, at) => then !== before[at])
      if (paper >= 0) {
        throw new Error(
          `paper ${paperLabel(code, printing.papers[paper]!.number)} would show another number than it was printed with: a calculated value that a paper shows keeps its formula`,
        )
      }
    } catch (error) {
      throw readableError(error)
    }
    // What each thing the change gives was until now: an answer as it was given, itself or by a
    // value's name.
    const was = (id: string, rule: QuestionRule): QuestionRule => {
      const so = standing.questions.find(question => question.id === id)!
      return {
        ...(rule.answer !== undefined || rule.from !== undefined
          ? so.from !== null
            ? { from: so.from }
            : { answer: so.answer! }
          : {}),
        ...(rule.tolerance !== undefined ? { tolerance: so.tolerance! } : {}),
        ...(rule.points !== undefined ? { points: so.points } : {}),
      }
    }
    const replaced: GradingChange = {
      ...(differing.questions
        ? {
            questions: Object.fromEntries(
              Object.entries(differing.questions).map(([id, rule]) => [id, was(id, rule)]),
            ),
          }
        : {}),
      ...(differing.formulas
        ? {
            formulas: Object.fromEntries(
              Object.keys(differing.formulas).map(name => [
                name,
                standing.formulas.find(value => value.name === name)!.formula,
              ]),
            ),
          }
        : {}),
    }
    await addHistory(
      data,
      code,
      [{ event: 'grading-changed', quiz: slug, change: differing, replaced }],
      now,
    )
    return true
  })
}
