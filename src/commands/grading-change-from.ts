/** Reads a change of grading as it is typed after `regrade`. */
import type { GradingChange, QuestionRule } from '../quiz/quiz'

type Kind = keyof QuestionRule | 'formula'

/** A change of grading as it is typed, a piece each: `answer:<question>=<value>`,
 * `from:<question>=<value's name>`, `tolerance:<question>=<number>`, `points:<question>=<number>`
 * and `formula:<value>=<formula>`. */
export function gradingChangeFrom(pieces: string[]): GradingChange {
  // Kept by name as given, whatever the name: a question called __proto__ is only a name here.
  const questions = new Map<string, QuestionRule>()
  const formulas = new Map<string, string>()
  for (const piece of pieces) {
    const { kind, name, value } = partsOf(piece)
    const rule = questions.get(name) ?? {}
    if (kind === 'formula' ? formulas.has(name) : rule[kind] !== undefined) {
      throw new Error(`${piece}: the ${kind} of ${name} is given twice`)
    }
    if (kind === 'formula') formulas.set(name, value)
    else questions.set(name, { ...rule, [kind]: ruleValue(piece, kind, value) })
  }
  return { questions: Object.fromEntries(questions), formulas: Object.fromEntries(formulas) }
}

function partsOf(piece: string): { kind: Kind; name: string; value: string } {
  const [, kind, name, value] =
    /^(answer|from|tolerance|points|formula):([^=]+)=(.*)$/s.exec(piece) ?? []
  if (kind === undefined) {
    throw new Error(
      `${piece}: say a change as answer:<question>=<value>, from:<question>=<value's name>, tolerance:<question>=<number>, points:<question>=<number> or formula:<value>=<formula>`,
    )
  }
  return { kind: kind as Kind, name: name!, value: value! }
}

const EXPECTED = {
  answer: 'an answer is a number in plain digits, or true or false',
  points: 'points are a number in plain digits',
  tolerance: 'a tolerance is a number in plain digits',
}

/** An answer is a number, the place of the right choice counted from 0 as a lesson writes it, or
 * true or false; `from` names the value of the quiz that is the answer on each paper. */
function ruleValue(piece: string, kind: keyof QuestionRule, value: string) {
  if (kind === 'from') return value
  if (kind === 'answer' && (value === 'true' || value === 'false')) return value === 'true'
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value)
  throw new Error(`${piece}: ${EXPECTED[kind]}`)
}
